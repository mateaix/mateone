# Workflows and approvals

Save repeated tasks as a workflow. You need a connected backend and permission to run it.

## Start small

**More → Workflows**

Open Workflows and create a workflow. For release notes, collect changes, check for omissions and ask someone to review. Use sample text on the first run.

Edit the JSON in the creation dialog. In the default example, Plan Task branches into Rust Audit and Java Audit. Human Gate waits for approval before Merge & Ship. Labels describe the flow. Actual actions depend on node configuration.

![Inspect the workflow definition before saving.](../../../public/screens/en-workflow.webp)

## Set dependencies

Run copy and compatibility checks in parallel if neither needs the other. Wait for both before summarizing. Add an approval step before actions that need a human decision.

## Follow a run

Choose the saved workflow and select Execute Run. Read the preceding output before approving. If a run fails, inspect the first failed node’s inputs and permissions.

Open the matching run in Execution History. At `WAITING_APPROVAL`, check the run ID and both branch results. Choose **Approve** to continue or **Reject** to decline. A node named “Merge & Ship” alone is no evidence that a deployment took place.

![Example run waiting for a decision at Human Gate.](../../../public/screens/en-approval.webp)

**Two approvals on one run?** The banner shows the first 12 characters of the run ID. Match the node label as well. Decide on one node, then check which nodes still show `WAITING_APPROVAL`.
