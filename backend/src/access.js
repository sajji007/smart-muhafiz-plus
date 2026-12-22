// Who may see or change what. Every rule about privacy between family members lives in this file.
import { J, deny, missing } from './lib.js';

export const isGuard = (m) => m?.role === 'owner' || m?.role === 'guardian';
export const membersOf = async (c, fid) => (await c.db.all(`SELECT m.*, u.name, u.kind, u.age_band, u.avatar, u.phone, u.login, u.status ustatus FROM members m JOIN users u ON u.id=m.user_id
  WHERE m.family_id=? AND m.status='active' AND u.status='active' ORDER BY m.joined_at, u.name`, fid)).map((m) => ({ ...m, care_for: J(m.care_for, []) }));
export async function memberOf(c, fid, uid) {
  const m = await c.db.one(`SELECT m.*, u.name, u.kind FROM members m JOIN users u ON u.id=m.user_id WHERE m.family_id=? AND m.user_id=? AND m.status='active' AND u.status='active'`, fid, uid);
  return m ? { ...m, care_for: J(m.care_for, []) } : null;
}
export const subject = async (c, uid) => (await memberOf(c, c.family.id, uid)) || missing();
/** May the signed-in person set things up FOR this member without asking? Only for themselves (adults) or a child they guard. */
export const manages = (c, m) => (m.user_id === c.user.id ? c.user.kind === 'adult' : m.kind === 'child' && isGuard(c.m));
/** May propose something (the adult must accept it): guardians, and caregivers for the people assigned to them. */
export const mayPropose = (c, m) => manages(c, m) || isGuard(c.m) || (c.m.role === 'caregiver' && c.m.care_for.includes(m.user_id));

export const shareOn = (s, now) => !!s && s.state === 'active' && (!s.expires_at || s.expires_at > now);
/** Location rule: sharing must be on now, and the viewer must be in the audience the person (or a child's guardian) chose. */
export function canSee(viewer, subj, share, now) {
  if (viewer.user_id === subj.user_id) return true;
  if (!shareOn(share, now)) return false;
  if (subj.kind === 'child' && isGuard(viewer)) return true;
  const a = J(share.audience, 'guardians');
  if (Array.isArray(a)) return a.includes(viewer.user_id);
  if (a === 'guardians') return isGuard(viewer);
  return a === 'all' && (viewer.role !== 'caregiver' || viewer.care_for.includes(subj.user_id));
}
/** Is this member listed for the viewer at all? Caregivers see guardians and the people they care for, not everyone. */
export const listed = (viewer, m) => viewer.role !== 'caregiver' || m.user_id === viewer.user_id || isGuard(m) || viewer.care_for.includes(m.user_id);
export const viewersOf = (members, subj, share, now) => members.filter((v) => v.user_id !== subj.user_id && canSee(v, subj, share, now)).map((v) => v.user_id);
/** Default people told about someone's check-ins: guardians, plus caregivers assigned to that person. */
export const defaultRecipients = (members, uid) => members.filter((m) => m.user_id !== uid && (isGuard(m) || (m.role === 'caregiver' && m.care_for.includes(uid)))).map((m) => m.user_id);
/** Keep only ids that are active members (never the person themselves). */
export const onlyMembers = (members, ids, self) => { const ok = new Set(members.map((m) => m.user_id)); return [...new Set(Array.isArray(ids) ? ids : [])].filter((x) => ok.has(x) && x !== self); };

export async function limitsOf(c, fid) {
  const s = await c.db.one(`SELECT p.*, s.ends_at, s.trial FROM subscriptions s JOIN plans p ON p.id=s.plan_id WHERE s.family_id=? AND s.status='active' AND s.starts_at<=? AND s.ends_at>? ORDER BY s.ends_at DESC LIMIT 1`, fid, c.now, c.now);
  const p = s || (await c.db.one("SELECT * FROM plans WHERE is_default=1 LIMIT 1"));
  return { plan: p.id, name: p.name, name_ur: p.name_ur, ends_at: s?.ends_at || null, trial: !!s?.trial, ...J(p.limits, {}) };
}
export async function wardOrSelf(c, uid) { // for emergency contacts, which belong to a person rather than a family
  if (!uid || uid === c.user.id) return { id: c.user.id, edit: c.user.kind === 'adult' };
  const ok = await c.db.one(`SELECT 1 x FROM members a JOIN members b ON a.family_id=b.family_id JOIN users u ON u.id=b.user_id
    WHERE a.user_id=? AND a.status='active' AND a.role IN ('owner','guardian') AND b.user_id=? AND b.status='active' AND u.kind='child'`, c.user.id, uid);
  return ok ? { id: uid, edit: true } : deny();
}
