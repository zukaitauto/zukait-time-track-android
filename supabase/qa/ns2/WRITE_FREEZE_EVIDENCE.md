# NS2 write freeze QA

Executed in isolated QA transactions, rolled back: installation/reapplication, default unfrozen, stock balance/reservation/movement delete rejection, invoice insert rejection, real workshop unrelated state update with sequential revision, consumables rejection and thaw, authenticated purchase RPC rejection/retry/replay with quantity increment exactly once, Painting NIL Actual RPC rejection/retry/replay using existing eligible job.

Not verified: non-NIL Painting, correction/cancellation RPC freeze, concurrent transactions, authenticated HTTP, full workshop workflow regression. No production deployment. Freeze covers all consumables section changes, not only Painting. Operator control is database-owner only. Existing legacy guards remain. Do not deploy until remaining acceptance gates pass.
