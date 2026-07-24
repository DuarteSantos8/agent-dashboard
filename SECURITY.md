# Security

## The threat model, stated plainly

AgentDeck hands out **root shells on the host it runs on**. It has **no authentication of its
own**. The only access control is an IP allowlist (`ALLOW_PREFIXES`), checked on both HTTP
requests and WebSocket upgrades.

That is a deliberate design choice for a tool that lives on a private network, and it means one
thing above all:

> **Reaching AgentDeck over the network is equivalent to having root on the machine.**

## Running it safely

- **Never expose it to the internet.** No port forwarding, no public reverse proxy, no
  Cloudflare Tunnel that terminates without auth.
- Reach it over **LAN or VPN** only.
- Set `ALLOW_PREFIXES` to the narrowest set of prefixes that works for you. The default (all of
  RFC 1918) is convenient, not secure.
- If a reverse proxy sits in front, put **real authentication** on it (Authelia, Basic Auth, an
  identity-aware proxy) *and* keep the route VPN-only.
- Prefer HTTPS. Beyond the obvious, browsers only grant the clipboard API in a secure context;
  over plain HTTP the app falls back to a more limited path.

## Reporting a vulnerability

If you find a problem that breaks the model above — for example a way past the allowlist, a path
traversal out of `UPLOAD_DIR`, or a way to reach a session you should not — please report it
privately through GitHub's **Report a vulnerability** button on the Security tab, rather than
opening a public issue.

Please include what you did, what happened, and what you expected. A proof of concept helps.
