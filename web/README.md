# Web

Next.js app for the frontend and API.

## Card orders

The Stripe webhook mints each paid Checkout Session once. Before a mint is broadcast, its signed transaction is saved in Redis as `card-order:<session>:<attempt>`, and `card-order:<session>:minted` is set once it's confirmed. These keys must not expire or be evicted, because they are what stops a second mint.

If a mint fails, the webhook returns an error and Stripe retries it. Resending the event from the Stripe dashboard is also safe. If the logs say to check a transaction by hand, look it up on a block explorer:

- If it minted the order, set `card-order:<session>:minted` to its hash.
- If it didn't, mint with the admin page, then set the same key to the new hash.
