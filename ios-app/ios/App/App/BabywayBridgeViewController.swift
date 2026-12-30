import UIKit
import Capacitor

class BabywayBridgeViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(BabywayPurchasesPlugin())
    }
}
