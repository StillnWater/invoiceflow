import { Membership, Audit } from '../models/workspace.model.js';
import { User } from '../models/user.model.js';

// The authenticated identity always remains available as actor. Only business
// routes resolve a member's selected workspace into the existing owner scope.
export const workspace = area => async (req, res, next) => {
  try {
    const owner = req.get('X-Workspace');
    if (!owner || owner === req.actor.id) return next();
    if (req.actor.role !== 'FREELANCER' || !/^[a-f0-9]{24}$/.test(owner)) return res.sendStatus(403);
    const membership = await Membership.findOne({ owner, member: req.actor._id });
    const account = membership && await User.findOne({ _id: owner, role: 'FREELANCER', status: 'ACTIVE' }).select('-passwordHash');
    if (!account) return res.status(403).json({ message: 'Workspace unavailable' });
    req.permissions = membership.permissions;
    req.user = account;
    if (!['GET', 'HEAD'].includes(req.method)) {
      if (area !== 'workspace' && !req.permissions.includes(area)) {
        return res.status(403).json({ message: 'You do not have permission to make this change.' });
      }
    }
    next();
  } catch (err) { next(err); }
};

export function audit(req, res) {
  if (['GET', 'HEAD'].includes(req.method) || req.originalUrl.startsWith('/api/workspace/draft')) return;
  res.once('finish', () => {
    Audit.create({ actor: req.actor._id, owner: req.user._id, method: req.method,
      path: req.originalUrl.split('?')[0].slice(0, 180), status: res.statusCode })
      .catch(err => console.error('Audit write failed:', err.message));
  });
}
