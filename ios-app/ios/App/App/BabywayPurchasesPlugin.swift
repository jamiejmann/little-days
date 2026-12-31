import Foundation
import Capacitor
import StoreKit

/// StoreKit 2 bridge for the 14-day Trial ($0 non-consumable) and Family Unlock.
/// Returns each transaction's signed JWS so the server can verify it. No prices are hard-coded.
@objc(BabywayPurchasesPlugin)
public class BabywayPurchasesPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "BabywayPurchasesPlugin"
    public let jsName = "BabywayPurchases"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "products", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "purchase", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "restore", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "launchPreview", returnType: CAPPluginReturnPromise)
    ]

    private let productIds: Set<String> = [
        "com.jamiejmann.littledays.trial14",
        "com.jamiejmann.littledays.family_unlock"
    ]

    @objc func products(_ call: CAPPluginCall) {
        Task {
            do {
                let storeProducts = try await Product.products(for: productIds)
                let list: [[String: Any]] = storeProducts.map { p in
                    [
                        "id": p.id,
                        "displayName": p.displayName,
                        "description": p.description,
                        "displayPrice": p.displayPrice,
                        "price": NSDecimalNumber(decimal: p.price).doubleValue,
                        "currencyCode": p.priceFormatStyle.currencyCode ?? ""
                    ]
                }
                call.resolve(["products": list])
            } catch {
                call.reject("Could not load prices", nil, error)
            }
        }
    }

    @objc func purchase(_ call: CAPPluginCall) {
        guard let id = call.getString("id"), productIds.contains(id) else {
            call.reject("Unknown product")
            return
        }
        Task {
            do {
                let storeProducts = try await Product.products(for: [id])
                guard let product = storeProducts.first else {
                    call.resolve(["status": "unavailable"])
                    return
                }
                let result = try await product.purchase()
                switch result {
                case .success(let verification):
                    let jws = verification.jwsRepresentation
                    let transaction = try checkVerified(verification)
                    await transaction.finish()
                    call.resolve([
                        "status": "purchased",
                        "jws": jws,
                        "productId": transaction.productID,
                        "originalTransactionId": String(transaction.originalID),
                        "environment": environmentName(transaction)
                    ])
                case .userCancelled:
                    call.resolve(["status": "cancelled"])
                case .pending:
                    call.resolve(["status": "pending"])
                @unknown default:
                    call.resolve(["status": "failed"])
                }
            } catch {
                call.resolve(["status": "failed", "message": error.localizedDescription])
            }
        }
    }

    @objc func restore(_ call: CAPPluginCall) {
        Task {
            do {
                try await AppStore.sync()
                var transactions: [[String: Any]] = []
                for await result in Transaction.currentEntitlements {
                    let jws = result.jwsRepresentation
                    guard let transaction = try? checkVerified(result) else { continue }
                    if transaction.revocationDate != nil { continue }
                    transactions.append([
                        "jws": jws,
                        "productId": transaction.productID,
                        "originalTransactionId": String(transaction.originalID),
                        "environment": environmentName(transaction),
                        "ownershipType": transaction.ownershipType == .familyShared ? "FAMILY_SHARED" : "PURCHASED"
                    ])
                }
                call.resolve(["status": "restored", "transactions": transactions])
            } catch {
                call.resolve(["status": "failed", "message": error.localizedDescription, "transactions": []])
            }
        }
    }

    /// Simulator screenshot helper. Reads `-paywallPreview <name>` from the launch arguments.
    @objc func launchPreview(_ call: CAPPluginCall) {
        let args = ProcessInfo.processInfo.arguments
        var preview = ""
        if let i = args.firstIndex(of: "-paywallPreview"), args.indices.contains(i + 1) {
            preview = args[i + 1]
        }
        var night = args.contains("-nightMode")
        var large = args.contains("-largeText")
        call.resolve(["preview": preview, "night": night, "largeText": large])
    }

    private func checkVerified<T>(_ result: VerificationResult<T>) throws -> T {
        switch result {
        case .unverified(_, let error):
            throw error
        case .verified(let value):
            return value
        }
    }

    private func environmentName(_ transaction: Transaction) -> String {
        if #available(iOS 16.0, *) {
            switch transaction.environment {
            case .sandbox: return "Sandbox"
            case .production: return "Production"
            case .xcode: return "Xcode"
            default: return "Sandbox"
            }
        }
        return "Sandbox"
    }
}
