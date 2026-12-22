# Privacy documentation
The public pages are `/privacy` and `/delete-account`. This is the background for them and for the Play Store form. Have a lawyer check it before public launch.

**Collected:** name, mobile number, password (hashed), optional picture and email; location only while sharing, a journey or an SOS is on; battery, permission state, phone model; check-ins, reminders, emergency contacts; support messages.
**Never collected:** microphone, camera, messages, call log, phone contacts, advertising id.

**Who sees location:** only the people the adult chose; for a child, the guardians and people they chose. Staff do not. SOS goes to emergency contacts and, if nobody answers, to other adult members.

| Data | Kept |
|---|---|
| Location while sharing | Family's setting (0 to 90 days, default 7), never longer than the plan allows (free: 2 days) |
| Journey route | 1 day after it ends |
| SOS place | 30 days (admin can change); the event itself stays |
| Check-ins 180 days, alerts 60 days, old journeys 90 days | then deleted |
| After account deletion | Everything above is deleted at once. SOS events stay without name or place. Backups run out by their own limit (default 14 backups) |

**Children:** the account is made by a parent or guardian who confirms this. The child sees when sharing is on. No ads and no profiling.

## Google Play
- Background location: needs the declaration form and a short video showing the in-app text ("Location permission"), then sharing working with the app closed.
- Data safety: location, name, phone number, device details; encrypted in transit; deletion available in the app. The deletion page Google asks for is `/delete-account`.
- Because children use it, read the Families policy and choose the target age groups carefully.
