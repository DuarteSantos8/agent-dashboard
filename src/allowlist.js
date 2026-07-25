// The only access control AgentDeck has: an IP allowlist. Whoever passes it gets a
// shell on this host, so keep ALLOW_PREFIXES narrow and stay off the public internet.
const { ALLOW_PREFIXES } = require('./config');

function ipAllowed(remote) {
  const ip = (remote || '').replace(/^::ffff:/, ''); // IPv4-mapped IPv6
  return ip === '127.0.0.1' || ip === '::1' || ALLOW_PREFIXES.some(p => ip.startsWith(p));
}

// Express middleware form.
function guard(req, res, next) {
  if (ipAllowed(req.socket.remoteAddress)) return next();
  res.status(403).send('VPN only.');
}

module.exports = { ipAllowed, guard };
