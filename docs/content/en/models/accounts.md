# Accounts and routing

For one local Codex account, start with [Local tools](local.md). Use subscriptions to manage separately authorized accounts.

## Add an account

Select the provider, then Add Account. Check the platform, plan and account label. Only use credentials the service permits for this integration.

![Priority 1 is highest. Quota is a configured value.](../../../public/screens/en-subscription.webp)

Use the selection test to inspect the preferred account and then send a short message. Never share passwords or browser cookies.

**Can I disable an account by setting quota to 0?** No. The current form converts 0 or an empty field to 100 on save. Reopen the account to verify the stored value. To test priority, set two authorized accounts to 1 and 2 and check the selection test.

## Inspect Smart Routing

Test each source separately, then check bridge health and usage in Smart Routing.

![Compare balanced, latency, cost and round-robin options.](../../../public/screens/en-routing.webp)

This screen saves the strategy in this browser. A highlighted option alone cannot verify the backend route. Select a specific provider if the account matters.

Automatic routing has a separate cost estimate. Savings compare your estimated usage with a frontier model. Check your provider’s invoice for charges. Remove secrets before sending, even with local routing rules enabled.

## Check costs and sharing

API usage, CLI subscriptions and workspace credits may be billed separately. Keep remote calls off for private sources. Share [a key-free example](provider.md) when someone needs the setup.
