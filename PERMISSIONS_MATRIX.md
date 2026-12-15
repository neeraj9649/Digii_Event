# Permissions matrix

All derived permissions are restricted to the active organisation. Each grant combines module, operation and scope. Organisation scope applies within the current tenant. Assigned scope matches owner, creator or assignment. Department, city and programme scopes compare the member's configured value to a record column. Custom roles and individual grants are supported, with MFA enforced for sensitive role grants.

| Role | Default access |
|---|---|
| Super Admin | Reserved bootstrap role definition. Organisation-wide wildcard grants where assigned. |
| Organisation Admin | All module operations in the current organisation. MFA. |
| Programme Director | Operational, HR, growth and finance modules, plus approvals and reports. MFA. |
| Programme Manager | Programme operations, CRM, event and project workflows, reports and approval viewing. |
| School Relationship Manager | School CRM, contacts, meetings, communications, documents and partnerships. |
| Business Development Manager | Sponsorships, commercial opportunities, government and ecosystem relationships, proposals and partnerships. |
| Event Manager | Events, checklists, participation-related records, speakers, invitations, teams and marketing. |
| Operations Executive | Assigned tasks, attendance, leave, work reports, meetings and event work. |
| HR Manager | Employee, team, department, attendance, leave and performance records plus HR approval. MFA. |
| Finance Manager | Finance and vendors, financial approval, related event and sponsor access, and reports. MFA. |
| Marketing Manager | Creative requests, campaigns and documents. |
| Employee | Assigned tasks, attendance, leave, work reports and meetings. |
| Intern | Assigned tasks, attendance and work reports. |
| Volunteer | Assigned events, agenda, tasks and checklists, view only. |
| School Representative | Linked institution's portal and requests. |
| Speaker | Linked speaker's portal and invitation summary. |
| Sponsor | Linked sponsor's approved portal summary. |
| Auditor | View access across the organisation. |

Standard actions are view, create, edit, delete (archive), assign, approve, reject, export, import and manage. Required relationships can only reference records visible to the actor. Approval decisions also require access to the target record. A second actor must review approvals. Reviewers cannot approve their own financial record. Privileged accounts use an authenticator code and changes to a member's access revoke sessions.

Platform-wide tenant switching and platform administration are pending. The active session always belongs to one organisation.
