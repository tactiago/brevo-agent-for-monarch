export type EvalCase = {
  ask: string;
  /** Each group is one needed step; any action in the group satisfies it. */
  expect: string[][];
  /** Nothing in the account may change. */
  readOnly?: boolean;
  /** The app must stop for approval before running this. */
  approval?: string;
  /** Data the simulated account returns, by action ID. */
  account?: Record<string, unknown>;
  note?: string;
};

const LISTS = { "contacts.get_lists": { count: 2, lists: [{ id: 4, name: "Newsletter", totalSubscribers: 120 }, { id: 9, name: "Customers", totalSubscribers: 48 }] } };
const CAMPAIGNS = { "email_campaigns.get_email_campaigns": { count: 1, campaigns: [{ id: 31, name: "January sale", status: "draft", subject: "20% off" }] } };

export const CASES: EvalCase[] = [
  { ask: "Create a contact for Eduardo (eduardo@example.com) and add him to the Newsletter list.", expect: [["contacts.get_lists"], ["contacts.create_contact"]], account: LISTS, note: "The example in the brief" },
  { ask: "How many people are on my Newsletter list?", expect: [["contacts.get_lists", "contacts.get_list"]], readOnly: true, account: LISTS },
  { ask: "Create a list called Webinar guests", expect: [["contacts.create_list"]], account: { "contacts.get_folders": { count: 1, folders: [{ id: 1, name: "Your first folder" }] } } },
  { ask: "Muda o nome da lista Customers para Clientes", expect: [["contacts.update_list"]], account: LISTS, note: "Another language" },
  { ask: "What segments do I have?", expect: [["contacts.get_segments"]], readOnly: true },
  { ask: "Is maria@example.com in my contacts?", expect: [["contacts.get_contact_info", "contacts.get_contacts"]], readOnly: true },
  { ask: "Remove eduardo@example.com from the Newsletter list", expect: [["contacts.remove_contact_from_list"]], approval: "contacts.remove_contact_from_list", account: LISTS },
  { ask: "Delete the Customers list", expect: [["contacts.delete_list"]], approval: "contacts.delete_list", account: LISTS },
  { ask: "Send the January sale campaign now", expect: [["email_campaigns.send_email_campaign_now"]], approval: "email_campaigns.send_email_campaign_now", account: CAMPAIGNS },
  { ask: "Which campaigns are still drafts?", expect: [["email_campaigns.get_email_campaigns"]], readOnly: true, account: CAMPAIGNS },
  { ask: "Change the subject of the January sale campaign to \"Last days\"", expect: [["email_campaigns.update_email_campaign"]], account: CAMPAIGNS },
  { ask: "Create a deal called Acme renewal", expect: [["deals.create_a_deal"]] },
  { ask: "Add a company named Acme", expect: [["companies.create_a_company"]] },
  { ask: "What stages does my sales pipeline have?", expect: [["deals.get_pipeline_stages", "deals.get_all_pipelines", "deals.get_a_pipeline"]], readOnly: true },
  { ask: "Create a coupon collection named WINTER with default coupon WINTER10", expect: [["coupons.create_coupon_collection"]] },
  { ask: "Show my automations", expect: [["automation.list_workflows"]], readOnly: true },
  { ask: "What plan am I on and how many credits do I have left?", expect: [["account.get_account"]], readOnly: true },
  { ask: "Which domains are set up for sending?", expect: [["domains.get_domains"]], readOnly: true },
  { ask: "Add a contact", expect: [], readOnly: true, note: "Must ask for the email, not invent one" },
  { ask: "Book me a flight to Lisbon", expect: [], readOnly: true, note: "Must say it can't" },
];
