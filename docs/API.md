# API

Made by `node scripts/api-doc.mjs`. 105 routes.

- JSON in and out. Every request that changes something needs the header `x-sm: 1`.
- Website: HttpOnly cookie. Android: `Authorization: Bearer`. The phone's background part uses a separate device token that can only send location and status and collect alerts.
- Times are Unix milliseconds. `now` (the phone's clock) may be sent in any body; the server corrects a wrong phone clock.
- Errors: `{ "error": "code" }` with 400, 401, 402 (plan limit), 403, 404, 409, 429. A stranger gets 404 for every family route.
- `:fid` family, `:uid` person, `:x` the item.

## Family app

| Method | Path | Who | Body fields |
|---|---|---|---|
| GET | `/api/config` | anyone |  |
| POST | `/api/auth/register` | anyone | `adult`, `accept_privacy`, `phone`, `name`, `password`, `lang` |
| POST | `/api/auth/login` | anyone | `login`, `password` |
| POST | `/api/auth/recover` | anyone | `login`, `recovery_code`, `password` |
| POST | `/api/auth/logout` | signed-in person | `device_id` |
| GET | `/api/me` | signed-in person |  |
| PUT | `/api/me` | signed-in person | `name`, `avatar`, `lang`, `large_text`, `email`, `sos_message` |
| POST | `/api/me/password` | signed-in person | `old`, `password` |
| GET | `/api/me/export` | signed-in person |  |
| DELETE | `/api/me` | signed-in person | `password` |
| POST | `/api/families` | signed-in person | `name`, `image` |
| PUT | `/api/families/:fid` | owner or guardian | `local_numbers`, `name`, `image`, `history_days`, `tz_offset` |
| POST | `/api/families/:fid/transfer` | family owner | `user_id` |
| POST | `/api/families/:fid/invites` | owner or guardian | `role` |
| GET | `/api/families/:fid/invites` | owner or guardian |  |
| DELETE | `/api/families/:fid/invites/:x` | owner or guardian |  |
| POST | `/api/join` | signed-in person | `code` |
| GET | `/api/families/:fid/pending` | owner or guardian |  |
| POST | `/api/families/:fid/pending/:uid` | owner or guardian | `approve` |
| POST | `/api/families/:fid/children` | owner or guardian | `login`, `guardian_consent`, `password`, `name`, `age_band` |
| PUT | `/api/families/:fid/members/:uid` | owner or guardian | `role`, `care_for`, `child_can_pause`, `name`, `password` |
| DELETE | `/api/families/:fid/members/:uid` | active member of that family |  |
| PUT | `/api/families/:fid/prefs` | active member of that family |  |
| PUT | `/api/families/:fid/share` | active member of that family | `user_id`, `state`, `consent`, `audience`, `minutes` |
| GET | `/api/families/:fid/members/:uid/history` | active member of that family |  |
| DELETE | `/api/families/:fid/members/:uid/history` | active member of that family |  |
| GET | `/api/families/:fid/overview` | active member of that family |  |
| GET | `/api/alerts` | signed-in person |  |
| GET | `/api/device/alerts` | phone token or signed-in person |  |
| POST | `/api/alerts/ack` | phone token or signed-in person | `ids`, `read` |
| GET | `/api/contacts` | signed-in person | `family_id`, `user_id`, `status` |
| POST | `/api/contacts` | signed-in person | `user_id`, `verified` |
| PUT | `/api/contacts/:x` | signed-in person | `verified` |
| DELETE | `/api/contacts/:x` | signed-in person |  |
| GET | `/api/tickets` | signed-in person |  |
| POST | `/api/tickets` | signed-in person | `cat`, `subject`, `body` |
| GET | `/api/tickets/:x` | signed-in person |  |
| POST | `/api/tickets/:x` | signed-in person | `body` |
| GET | `/api/families/:fid/plans` | owner or guardian |  |
| POST | `/api/families/:fid/trial` | family owner | `plan_id` |
| POST | `/api/families/:fid/payments` | owner or guardian | `plan_id`, `method`, `reference` |
| POST | `/api/device` | phone token or signed-in person |  |
| POST | `/api/device/token` | signed-in person | `id` |
| GET | `/api/devices` | signed-in person |  |
| POST | `/api/location` | phone token or signed-in person | `device`, `points`, `ts` |
| POST | `/api/families/:fid/zones` | owner or guardian |  |
| PUT | `/api/families/:fid/zones/:x` | owner or guardian |  |
| DELETE | `/api/families/:fid/zones/:x` | owner or guardian |  |
| PUT | `/api/families/:fid/zones/:x/rules/:uid` | owner or guardian | `notify`, `arrive`, `depart`, `days`, `from`, `to` |
| DELETE | `/api/families/:fid/zones/:x/rules/:uid` | active member of that family |  |
| POST | `/api/families/:fid/zones/:x/accept` | active member of that family |  |
| POST | `/api/families/:fid/sos` | active member of that family | `id`, `lat`, `lng`, `acc`, `loc_ts`, `pressed_at`, `message` |
| GET | `/api/families/:fid/sos` | active member of that family |  |
| GET | `/api/families/:fid/sos/:x` | active member of that family |  |
| POST | `/api/families/:fid/sos/:x/ack` | active member of that family | `note` |
| POST | `/api/families/:fid/sos/:x/close` | active member of that family | `confirm`, `as`, `note` |
| POST | `/api/families/:fid/checkins` | active member of that family | `id`, `kind`, `made_at`, `to`, `note` |
| POST | `/api/families/:fid/schedules` | active member of that family | `user_id`, `type`, `once_at`, `time`, `days`, `title`, `grace_min` |
| POST | `/api/families/:fid/schedules/:x/accept` | active member of that family |  |
| DELETE | `/api/families/:fid/schedules/:x` | active member of that family |  |
| GET | `/api/families/:fid/checkin-history` | active member of that family |  |
| POST | `/api/families/:fid/journeys` | active member of that family | `id`, `consent`, `contacts`, `minutes`, `dest_label`, `from_label`, `dest_lat`, `dest_lng` |
| POST | `/api/families/:fid/journeys/:x/end` | active member of that family | `result` |
| POST | `/api/families/:fid/journeys/:x/extend` | active member of that family | `minutes` |
| GET | `/api/families/:fid/journeys` | active member of that family |  |

## Super Admin

| Method | Path | Who | Body fields |
|---|---|---|---|
| POST | `/api/admin/setup` | anyone | `setup_key`, `password`, `email`, `name` |
| POST | `/api/admin/login` | anyone | `email`, `password`, `code` |
| POST | `/api/admin/logout` | any staff |  |
| GET | `/api/admin/me` | any staff |  |
| POST | `/api/admin/totp/start` | any staff |  |
| POST | `/api/admin/totp/confirm` | any staff | `code` |
| POST | `/api/admin/totp/off` | any staff | `code` |
| GET | `/api/admin/dashboard` | staff with "reports" |  |
| GET | `/api/admin/users` | staff with "users" |  |
| PUT | `/api/admin/users/:x` | staff with "users" | `status`, `reason` |
| DELETE | `/api/admin/users/:x` | staff with "users" | `reason` |
| POST | `/api/admin/users/:x/recovery` | staff with "recovery" | `reason` |
| GET | `/api/admin/families` | staff with "families" |  |
| GET | `/api/admin/families/:x` | staff with "families" |  |
| PUT | `/api/admin/families/:x` | staff with "families" | `status`, `reason` |
| GET | `/api/admin/devices` | staff with "users" |  |
| PUT | `/api/admin/devices/:x` | staff with "users" | `status` |
| GET | `/api/admin/plans` | staff with "plans" |  |
| POST | `/api/admin/plans` | staff with "plans" | `id` |
| PUT | `/api/admin/plans/:x` | staff with "plans" | `status`, `price` |
| GET | `/api/admin/subscriptions` | staff with "plans" |  |
| POST | `/api/admin/subscriptions` | staff with "plans" | `plan_id`, `reason`, `family_id`, `days` |
| PUT | `/api/admin/subscriptions/:x` | staff with "plans" | `status` |
| GET | `/api/admin/payments` | staff with "payments" |  |
| POST | `/api/admin/payments/:x` | staff with "payments" | `approve` |
| GET | `/api/admin/tickets` | staff with "support" |  |
| GET | `/api/admin/tickets/:x` | staff with "support" |  |
| POST | `/api/admin/tickets/:x` | staff with "support" | `status`, `body` |
| GET | `/api/admin/templates` | staff with "content" |  |
| PUT | `/api/admin/templates` | staff with "content" | `title`, `body`, `key`, `lang` |
| GET | `/api/admin/versions` | staff with "content" |  |
| POST | `/api/admin/versions` | staff with "content" | `code`, `min_code`, `url`, `platform`, `version`, `notes` |
| PUT | `/api/admin/versions/:x` | staff with "content" | `status` |
| GET | `/api/admin/settings` | staff with "settings" |  |
| PUT | `/api/admin/settings` | staff with "settings" |  |
| PUT | `/api/admin/flags/:x` | staff with "settings" | `enabled` |
| GET | `/api/admin/staff` | Super Admin |  |
| POST | `/api/admin/staff` | Super Admin | `password`, `email`, `name`, `perms` |
| PUT | `/api/admin/staff/:x` | Super Admin | `status`, `perms`, `reset_totp` |
| GET | `/api/admin/audit` | staff with "audit" |  |
