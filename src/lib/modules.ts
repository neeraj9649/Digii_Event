export type FieldType = "text" | "textarea" | "email" | "url" | "number" | "date" | "datetime" | "checkbox" | "select";
export type Field = { key: string; label: string; type: FieldType; required?: boolean; choices?: string[] };
export type Link = { key: string; label: string; kind: string; required?: boolean; multiple?: boolean };
export type StageOption = { key: string; label: string };
export type Module = {
  kind: string; label: string; singular: string; group: string; icon: string;
  stages: StageOption[]; fields: Field[]; links: Link[]; schedule?: string; deadline?: string;
  money?: string; pipeline?: boolean; city?: boolean; unique?: "title" | "email";
  strict?: boolean; approvals?: string[];
};

export function keyOf(value: string) {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

const stages = (value: string) => value.split("|").map(label => ({ key: keyOf(label), label }));
const options = (key: string, label: string, choices: string) => ({ key, label, type: "select" as const, choices: choices.split("|") });
const fields = (value: string): Field[] => value ? value.split("|").map(spec => {
  const [key, label, type = "text", required] = spec.split(":");
  return { key, label, type: type as FieldType, required: required === "yes" };
}) : [];
const link = (key: string, label: string, kind: string, required = false, multiple = false): Link =>
  ({ key, label, kind, required, multiple });
const school = link("school", "School", "schools");
const event = link("event", "Event", "events");
const contact = link("contact", "Contact", "contacts");
const employee = link("employee", "Employee", "employees");
const sponsor = link("sponsor", "Sponsor", "sponsors");
const programme = link("programme", "Programme", "programmes");
const parentLinks = [school, contact, event, sponsor, link("speaker", "Speaker", "speakers"), link("opportunity", "Opportunity", "opportunities"), link("partnership", "Partnership", "partnerships")];

function define(kind: string, label: string, singular: string, group: string, icon: string, flow: string, config: Partial<Module> = {}): Module {
  return { kind, label, singular, group, icon, stages: stages(flow), fields: [], links: [], ...config };
}

export const modules = [
  define("schools", "Schools CRM", "School", "Relationships", "school", "Identified|Research Completed|Contact Established|Initial Communication Sent|Interested|Meeting Scheduled|Meeting Completed|Proposal Shared|Negotiation|Event Confirmed|Event Completed|Annual Partnership Proposed|Annual Partnership Active|Commercial Opportunity Identified|Client Converted|Renewal Due|On Hold|Not Interested", {
    city: true, deadline: "Next follow-up", pipeline: true, unique: "title", links: [programme],
    fields: [...fields("schoolType:School type|board:Education board|ownership:Ownership type|affiliation:Affiliation details|established:Establishment year:number|website:Website:url|email:Official email:email|phone:Official phone|address:Address:textarea|district:District|state:State|postal:PIN code|branches:Number of branches:number|students:Student strength:number|teachers:Teacher strength:number|classes:Classes offered|medium:Medium of instruction|capacity:Seating capacity:number|facilities:Facilities and labs:textarea|systems:Existing software systems:textarea|initiatives:Academic and innovation initiatives:textarea|vendors:Existing vendors|requirements:Institutional requirements:textarea|challenges:Technology challenges:textarea|decisionHierarchy:Decision-making hierarchy:textarea|channel:Preferred communication channel|category:Relationship category|leadSource:Lead source|lastInteraction:Last interaction:date|feedback:School feedback:textarea|commitments:Outstanding commitments:textarea"), options("priority", "Priority", "Low|Normal|High|Critical")],
  }),
  define("contacts", "Contacts", "Contact", "Relationships", "contact", "Active|Inactive|Opted Out", {
    city: true, unique: "email", links: [link("schools", "Affiliated schools", "schools", false, true), link("sponsors", "Affiliated sponsors", "sponsors", false, true)],
    fields: [...fields("designation:Designation|organisation:Organisation|email:Email:email|phone:Phone|alternate:Alternate contact method|tags:Tags|preferences:Communication preferences:textarea|emailConsent:Consented to email:checkbox|whatsappConsent:Consented to WhatsApp:checkbox|consentReason:Consent source or reference"), options("category", "Category", "School management|Teacher|Government official|Founder|Mentor|Investor|Corporate|University|Vendor|Media|Other")],
  }),
  define("speakers", "Speakers & Mentors", "Speaker", "Relationships", "mic", "Identified|Approached|Interested|Onboarded|Inactive", {
    city: true, links: [{ ...contact, required: true }], fields: fields("designation:Designation|organisation:Organisation|biography:Biography:textarea|linkedin:LinkedIn:url|expertise:Expertise|topics:Preferred topics|category:Category|languages:Languages|audience:Preferred audience|travel:Travel preferences:textarea"), money: "Honorarium",
  }),
  define("government", "Government Relations", "Government stakeholder", "Relationships", "landmark", "Identified|Contacted|Engaged|Approval Pending|Verified Partner|Inactive", {
    city: true, deadline: "Next follow-up", approvals: ["verified-partner"], links: [contact], fields: fields("department:Department|organisation:Ministry or organisation|designation:Designation|jurisdiction:Jurisdiction|address:Office address:textarea|schemes:Relevant schemes:textarea|possibilities:Partnership opportunities:textarea|reference:Official reference|commitments:Commitments:textarea"),
  }),
  define("ecosystem", "Ecosystem Partners", "Ecosystem partner", "Relationships", "network", "Identified|Engaged|Proposal Shared|Active|Renewal Due|Expired", {
    city: true, schedule: "Signing date", deadline: "Expiry date", links: [contact], fields: fields("category:Partner category|website:Website:url|contribution:Contribution history:textarea|agreement:MoU reference|deliverables:Deliverables:textarea"),
  }),
  define("events", "Events", "Event", "Operations", "calendar", "Draft|Proposed|Internal Review|Management Approved|School Confirmation Pending|School Confirmed|Planning|Speaker Confirmation|Sponsorship Confirmation|Ready for Execution|Live|Completed|Reporting Pending|Financial Settlement Pending|Closed|Postponed|Cancelled|Rescheduled", {
    city: true, schedule: "Start date and time", deadline: "End date and time", money: "Planned budget", pipeline: true, strict: true,
    approvals: ["management-approved", "closed"],
    links: [link("schools", "Schools", "schools", false, true), programme, link("speakers", "Speakers", "speakers", false, true), link("sponsors", "Sponsors", "sponsors", false, true), link("partners", "Ecosystem partners", "ecosystem", false, true), link("template", "Event template", "event-templates")],
    fields: [...fields("theme:Theme|venue:Venue|audience:Expected audience|expectedStudents:Expected students:number|targetClasses:Target classes|objectives:Event objectives:textarea|resources:Required resources:textarea|coordinator:Event coordinator|emergency:Emergency contact|capacity:Registration capacity:number|registrationUntil:Registration deadline:date|registrationOpen:Public registration open:checkbox|requireApproval:Registration approval required:checkbox|actualStudents:Actual student participation:number|closureException:Closure exception reason:textarea"), options("type", "Event type", "School seminar|Entrepreneurship workshop|Startup awareness session|AI workshop|Skill development programme|Leadership workshop|Innovation challenge|School ideathon|Founder interaction|Government stakeholder session|Faculty development programme|School leadership roundtable|Startup exhibition|District-level competition|Annual innovation summit|Custom")],
  }),
  define("tasks", "Tasks & Projects", "Task", "Operations", "task", "Backlog|To Do|In Progress|Under Review|Blocked|Completed|Cancelled", {
    schedule: "Start date", deadline: "Due date", pipeline: true,
    links: [...parentLinks, link("project", "Project", "projects"), link("parent", "Parent task", "tasks"), link("dependencies", "Dependencies", "tasks", false, true)],
    fields: [...fields("estimate:Estimated minutes:number|logged:Logged minutes:number|progress:Progress percent:number|recurrence:Repeat every days:number|approvalRequired:Approval required:checkbox"), options("priority", "Priority", "Low|Normal|High|Urgent")],
  }),
  define("communications", "Communication Centre", "Communication", "Operations", "send", "Logged|Draft|Approved|Queued|Provider Accepted|Delivered|Failed|Delivery Uncertain", {
    schedule: "Interaction or scheduled date", deadline: "Follow-up due", links: [...parentLinks, link("template", "Communication template", "communication-templates")], approvals: ["approved"],
    fields: [...fields("recipient:Email address or WhatsApp number|body:Message or interaction notes:textarea|templateName:Approved WhatsApp template name|language:Template language code"), options("channel", "Channel", "Phone call|Physical visit|Online meeting|Email|WhatsApp")],
  }),
  define("meetings", "Meetings", "Meeting", "Additional", "calendar", "Scheduled|Completed|Cancelled", {
    schedule: "Start date and time", deadline: "End date and time", links: [...parentLinks, link("participants", "Contacts attending", "contacts", false, true)],
    fields: fields("agenda:Agenda:textarea|location:Location|url:Meeting link:url|minutes:Meeting minutes:textarea|decisions:Decisions:textarea|actionItems:Action items, one per line:textarea"),
  }),
  define("sponsors", "Sponsorships", "Sponsor", "Growth & Finance", "handshake", "Prospect Identified|Research Completed|Contacted|Meeting Scheduled|Meeting Completed|Proposal Shared|Negotiation|Verbal Confirmation|Agreement Signed|Advance Received|Active Sponsorship|Deliverables Completed|Final Payment Pending|Closed|Renewal Due|Lost", {
    city: true, deadline: "Next follow-up", money: "Estimated sponsorship", pipeline: true, approvals: ["agreement-signed"],
    links: [contact, event, link("package", "Sponsorship package", "packages")],
    fields: [...fields("industry:Industry|website:Website:url|size:Organisation size|interests:Sponsorship interests:textarea|negotiation:Negotiation notes:textarea|agreement:Agreement reference"), options("funding", "Funding classification", "Commercial sponsorship|Restricted CSR funding")],
  }),
  define("partnerships", "Institutional Partnerships", "Institutional partnership", "Growth & Finance", "handshake", "Proposed|Review|Active|Renewal Due|Renewed|Expired|Cancelled", {
    schedule: "Start date", deadline: "End date", money: "Annual fee", approvals: ["active"], links: [{ ...school, required: true }, link("plan", "Membership plan", "membership-plans")],
    fields: fields("workshops:Included workshops:number|mentoring:Mentoring sessions:number|training:Teacher training:textarea|innovation:Innovation activities:textarea|agreement:Agreement reference|satisfaction:Partner satisfaction"),
  }),
  define("opportunities", "Business Opportunities", "Business opportunity", "Growth & Finance", "briefcase", "Requirement Identified|Qualified|Requirement Assessment|Demo Scheduled|Demo Completed|Proposal Shared|Negotiation|Pilot|Contract Signed|Won|Lost|On Hold", {
    deadline: "Expected closure", money: "Estimated deal value", pipeline: true, approvals: ["contract-signed"], links: [{ ...school, required: true }, contact, link("service", "Product or service", "services")],
    fields: fields("requirements:Requirements:textarea|probability:Probability percent:number|competitors:Competitors:textarea|budget:Budget discussion|contract:Contract reference|payment:Payment terms|lostReason:Lost reason:textarea"),
  }),
  define("employees", "Employee Management", "Employee", "People", "users", "Onboarding|Active|On Leave|Exiting|Inactive", {
    city: true, schedule: "Joining date", unique: "email", links: [link("manager", "Reporting manager", "employees"), link("department", "Department", "departments"), link("programmes", "Programmes", "programmes", false, true)],
    fields: [...fields("employeeId:Employee ID|email:Official email:email|phone:Phone|designation:Designation|office:Office location|skills:Skills|qualifications:Qualifications|emergency:Emergency contact|assets:Assigned assets:textarea"), options("employmentType", "Employment type", "Employee|Intern|Consultant|Contract staff|Volunteer")],
  }),
  define("departments", "Teams & Departments", "Department", "People", "network", "Active|Inactive", { city: true, unique: "title", links: [employee], fields: fields("targets:Department targets:textarea|workload:Resource plan:textarea") }),
  define("teams", "Teams", "Team", "Additional", "users", "Active|Inactive", { city: true, links: [link("department", "Department", "departments"), link("leader", "Team leader", "employees"), link("members", "Team members", "employees", false, true), event], fields: fields("targets:Team targets:textarea|resources:Resource allocation:textarea") }),
  define("attendance", "Attendance & Leave", "Attendance entry", "People", "clock", "Checked In|Checked Out|Correction Requested|Corrected|Rejected", { schedule: "Check-in", deadline: "Check-out", approvals: ["corrected"], links: [employee], fields: [...fields("correction:Correction details:textarea|correctedIn:Requested check-in:datetime|correctedOut:Requested check-out:datetime|location:Field visit location"), options("mode", "Work mode", "Office|Field visit|Work from home")] }),
  define("leave", "Leave Requests", "Leave request", "Additional", "clock", "Requested|Approved|Rejected|Cancelled", { schedule: "Leave starts", deadline: "Leave ends", approvals: ["approved"], links: [employee, link("type", "Leave category", "leave-types", true)], fields: fields("reason:Reason:textarea") }),
  define("daily-reports", "Daily Work Reports", "Daily work report", "Additional", "report", "Draft|Submitted|Under Review|Revision Requested|Approved", { schedule: "Work date", approvals: ["approved"], links: [employee], fields: fields("schools:Schools contacted:number|calls:Calls completed:number|emails:Emails sent:number|followups:Follow-ups completed:number|meetings:Meetings attended:number|visits:School visits:number|speakers:Speakers approached:number|sponsors:Sponsors approached:number|proposals:Proposals shared:number|tasks:Tasks completed:number|pending:Pending activities:textarea|challenges:Challenges:textarea|plan:Tomorrow’s action plan:textarea|feedback:Manager feedback:textarea") }),
  define("performance", "Performance Reviews", "Performance review", "Additional", "report", "Draft|Under Review|Approved", { schedule: "Review period start", deadline: "Review period end", approvals: ["approved"], links: [{ ...employee, required: true }, link("kpi", "KPI definition", "kpis")], fields: fields("target:Target:number|actual:Achievement:number|quality:Quality score:number|outcomes:Successful outcomes:textarea|feedback:Manager feedback:textarea") }),
  define("projects", "Projects", "Project", "Additional", "briefcase", "Planned|Active|On Hold|Completed|Cancelled", { schedule: "Start date", deadline: "Due date", links: [programme, event, school, link("team", "Team", "teams")] }),
  define("programmes", "Programmes", "Programme", "Additional", "school", "Planned|Active|Completed|Archived", { schedule: "Start date", deadline: "End date", city: true, unique: "title", fields: fields("theme:Theme|objectives:Objectives:textarea") }),
  define("event-templates", "Event Templates", "Event template", "Additional", "task", "Active|Inactive", { fields: fields("steps:Checklist lines, offset-days followed by task title:textarea") }),
  define("event-checklists", "Event Checklists", "Checklist item", "Additional", "task", "Open|In Progress|Completed|Waived", { deadline: "Due date", links: [{ ...event, required: true }], fields: fields("category:Category|evidence:Evidence or completion notes:textarea") }),
  define("agenda", "Event Agenda", "Agenda item", "Additional", "calendar", "Planned|Delayed|Live|Completed|Cancelled", { schedule: "Start time", deadline: "End time", links: [{ ...event, required: true }, link("speaker", "Speaker", "speakers")], fields: fields("location:Room or location|resources:Resources") }),
  define("event-issues", "Event Issues", "Event issue", "Additional", "task", "Open|In Progress|Resolved", { links: [{ ...event, required: true }], fields: [options("severity", "Severity", "Low|Moderate|High|Urgent"), ...fields("resolution:Resolution:textarea")] }),
  define("event-feedback", "Event Feedback", "Event feedback", "Additional", "report", "Submitted|Reviewed", { links: [{ ...event, required: true }, school, contact], fields: fields("rating:Rating out of five:number|feedback:Feedback:textarea") }),
  define("event-reports", "Event Reports", "Event report", "Additional", "report", "Draft|Under Review|Approved", { approvals: ["approved"], links: [{ ...event, required: true }], fields: fields("outcomes:Outcomes:textarea|students:Students reached:number|highlights:Highlights:textarea") }),
  define("invitations", "Speaker Invitations", "Speaker invitation", "Additional", "mic", "Draft|Invited|Confirmed|Declined|Session Completed|Appreciation Shared", { schedule: "Session starts", deadline: "Session ends", links: [{ ...event, required: true }, link("speaker", "Speaker", "speakers", true)], money: "Honorarium", fields: fields("travel:Travel arrangements:textarea|response:Response notes:textarea") }),
  define("availability", "Speaker Availability", "Availability entry", "Additional", "clock", "Available|Unavailable", { schedule: "Starts", deadline: "Ends", links: [link("speaker", "Speaker", "speakers", true)] }),
  define("government-letters", "Government Correspondence", "Government correspondence", "Additional", "landmark", "Draft|Review|Approved|Dispatched|Received", { approvals: ["approved"], schedule: "Correspondence date", links: [link("stakeholder", "Government stakeholder", "government", true)], fields: fields("direction:Direction|reference:Reference number|body:Letter body:textarea") }),
  define("packages", "Sponsorship Packages", "Sponsorship package", "Additional", "briefcase", "Available|Inactive", { money: "Package price", fields: fields("slots:Available slots:number|coverage:Campaign and event coverage:textarea|rights:Branding rights:textarea|digital:Digital deliverables:textarea|speaking:Speaking opportunities:textarea|reporting:Reporting commitments:textarea|exclusive:Exclusivity:checkbox") }),
  define("deliverables", "Deliverables", "Deliverable", "Additional", "task", "Planned|In Progress|Submitted|Verified|Overdue", { deadline: "Due date", approvals: ["verified"], links: parentLinks, fields: fields("proof:Proof reference|requirements:Requirements:textarea") }),
  define("membership-plans", "Membership Plans", "Membership plan", "Additional", "handshake", "Active|Inactive", { money: "Plan fee", fields: fields("workshops:Workshop allocation:number|mentoring:Mentoring allocation:number|benefits:Benefits:textarea") }),
  define("services", "Products & Services", "Product or service", "Additional", "briefcase", "Active|Inactive", { money: "List price", fields: fields("code:Service code|category:Category") }),
  define("proposals", "Proposals & Agreements", "Proposal or agreement", "Additional", "file", "Draft|Review|Approved|Shared|Signed|Declined|Expired", { deadline: "Expiry", money: "Proposed value", approvals: ["approved"], links: parentLinks, fields: fields("category:Document type|reference:Reference number|terms:Terms:textarea|signedAt:Signing date:date") }),
  define("finance", "Finance", "Financial record", "Growth & Finance", "wallet", "Draft|Submitted|Approved|Posted|Rejected|Voided", { money: "Amount", deadline: "Payment due", schedule: "Transaction date", strict: true, approvals: ["approved"],
    links: [...parentLinks, link("vendor", "Vendor", "vendors"), link("invoice", "Invoice", "finance"), link("reverses", "Reverses entry", "finance")],
    fields: [options("category", "Transaction type", "Budget|Expense|Reimbursement|Invoice|Payment received|Payment made|Adjustment"), options("account", "Funding classification", "Operating|Commercial sponsorship|Restricted CSR funding|Membership|Workshops|Software|Services"), ...fields("invoiceNumber:Invoice number|taxNumber:GST number|tax:Tax in minor units:number|reference:Payment or receipt reference|financialYear:Financial year")],
  }),
  define("vendors", "Vendors", "Vendor", "Additional", "users", "Active|Inactive", { links: [contact], fields: fields("taxNumber:GST number|address:Billing address:textarea|terms:Payment terms") }),
  define("documents", "Documents", "Document", "Growth & Finance", "file", "Draft|Review|Approved|Archived", { deadline: "Expiry date", approvals: ["approved"], links: [...parentLinks, employee, link("financial", "Financial record", "finance")], fields: fields("category:Document category|folder:Folder|confidential:Confidential:checkbox") }),
  define("marketing", "Marketing", "Creative request", "Operations", "marketing", "Request Created|Assigned to Designer|In Progress|Under Review|Revision Requested|Approved|Published|Archived", { schedule: "Publication date", deadline: "Creative due date", approvals: ["approved"], links: [event, sponsor, link("campaign", "Campaign", "campaigns")], fields: fields("channel:Publication channel|requirements:Creative requirements:textarea|caption:Caption:textarea|url:Publication link:url") }),
  define("campaigns", "Marketing Campaigns", "Campaign", "Additional", "marketing", "Planned|Active|Closed", { schedule: "Start date", deadline: "End date", links: [programme, sponsor], fields: fields("reach:Reach:number|engagements:Engagements:number|goals:Goals:textarea") }),
  define("kpis", "KPI Definitions", "KPI definition", "Additional", "report", "Active|Inactive", { fields: fields("weight:Weight percent:number|target:Target:number|measure:Measurement definition:textarea"), links: [link("department", "Department", "departments")] }),
  define("leave-types", "Leave Categories", "Leave category", "Additional", "clock", "Active|Inactive", { fields: fields("allowance:Annual allowance in days:number|paid:Paid leave:checkbox") }),
  define("holidays", "Holidays", "Holiday", "Additional", "calendar", "Scheduled|Cancelled", { schedule: "Holiday date", city: true }),
  define("communication-templates", "Communication Templates", "Communication template", "Additional", "send", "Active|Inactive", { fields: fields("subject:Subject|body:Template body:textarea|providerTemplate:Approved WhatsApp template|language:Language code") }),
  define("support", "External Requests", "External request", "Additional", "contact", "New|In Progress|Resolved|Closed", { deadline: "Response due", links: [school, event], fields: [options("category", "Request type", "Event request|Additional workshop|Feedback|Support|Other")] }),
];

const byKind = new Map(modules.map(module => [module.kind, module]));
export const moduleFor = (kind: string) => byKind.get(kind);
export const activeStageLabel = (module: Module, status: string) =>
  module.stages.find(stage => stage.key === status)?.label ?? status.split("-").map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(" ");

export const EVENT_TEMPLATE = [
  [-15, "School confirmation"], [-12, "Speaker invitations"], [-10, "Sponsorship confirmation"],
  [-7, "Poster and agenda approval"], [-3, "Final material preparation"], [-1, "Final coordination"],
  [0, "Event execution"], [1, "Thank-you communication"], [3, "Impact report"], [7, "School follow-up"],
] as const;
