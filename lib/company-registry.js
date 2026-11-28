// Candidate public ATS boards. Availability can change and is checked at fetch time.
// The web-search agent reads these through the employers' own public feeds —
// the same permitted sources the manual "Add source" form uses.
export const COMPANY_REGISTRY = [
  // Global tech companies
  { name: 'Stripe', provider: 'greenhouse', board: 'stripe' },
  { name: 'Datadog', provider: 'greenhouse', board: 'datadog' },
  { name: 'Coinbase', provider: 'greenhouse', board: 'coinbase' },
  { name: 'Affirm', provider: 'greenhouse', board: 'affirm' },
  { name: 'Pinterest', provider: 'greenhouse', board: 'pinterest' },
  { name: 'Airbnb', provider: 'greenhouse', board: 'airbnb' },
  { name: 'Lyft', provider: 'greenhouse', board: 'lyft' },
  { name: 'Twilio', provider: 'greenhouse', board: 'twilio' },
  { name: 'Reddit', provider: 'greenhouse', board: 'reddit' },
  { name: 'Robinhood', provider: 'greenhouse', board: 'robinhood' },
  { name: 'Instacart', provider: 'greenhouse', board: 'instacart' },
  { name: 'Dropbox', provider: 'greenhouse', board: 'dropbox' },
  { name: 'Postman', provider: 'greenhouse', board: 'postman' },
  { name: 'Groww', provider: 'greenhouse', board: 'groww' },
  { name: 'OpenAI', provider: 'ashby', board: 'openai' },
  { name: 'Ramp', provider: 'ashby', board: 'ramp' },
  { name: 'Notion', provider: 'ashby', board: 'notion' },
  { name: 'Perplexity', provider: 'ashby', board: 'perplexity' },
  { name: 'Linear', provider: 'ashby', board: 'linear' },
  { name: 'Sequence', provider: 'ashby', board: 'sequence' },
  // Additional AI/ML focused companies
  { name: 'Anthropic', provider: 'ashby', board: 'anthropic' },
  { name: 'Hugging Face', provider: 'greenhouse', board: 'huggingface' },
  { name: 'Weights & Biases', provider: 'greenhouse', board: 'wandb' },
  { name: 'Scale AI', provider: 'greenhouse', board: 'scaleai' },
  { name: 'Cohere', provider: 'ashby', board: 'cohere' },
  { name: 'Adept', provider: 'greenhouse', board: 'adept' },
  { name: 'Character AI', provider: 'greenhouse', board: 'character-ai' },
  { name: 'Replicate', provider: 'greenhouse', board: 'replicate' },
  { name: 'LangChain', provider: 'greenhouse', board: 'langchain' },
  { name: 'LlamaIndex', provider: 'greenhouse', board: 'llamaindex' },
  // India-relevant tech companies (Greenhouse)
  { name: 'Zerodha', provider: 'greenhouse', board: 'zerodha' },
  { name: 'PhonePe', provider: 'greenhouse', board: 'phonepe' },
  { name: 'Razorpay', provider: 'greenhouse', board: 'razorpay' },
  { name: 'Cred', provider: 'greenhouse', board: 'cred' },
  { name: 'Meesho', provider: 'greenhouse', board: 'meesho' },
  { name: 'Unacademy', provider: 'greenhouse', board: 'unacademy' },
  { name: 'PhysicsWallah', provider: 'greenhouse', board: 'physicswallah' },
  { name: 'Swiggy', provider: 'greenhouse', board: 'swiggy' },
  { name: 'Zomato', provider: 'greenhouse', board: 'zomato' },
  { name: 'Ola', provider: 'greenhouse', board: 'ola' },
  { name: 'Freshworks', provider: 'greenhouse', board: 'freshworks' },
  { name: 'BrowserStack', provider: 'greenhouse', board: 'browserstack' },
  { name: 'Hasura', provider: 'greenhouse', board: 'hasura' },
  { name: 'Supabase', provider: 'greenhouse', board: 'supabase' },
  { name: 'Vercel', provider: 'greenhouse', board: 'vercel' },
  { name: 'Netlify', provider: 'greenhouse', board: 'netlify' },
  { name: 'Cloudflare', provider: 'greenhouse', board: 'cloudflare' },
  { name: 'GitLab', provider: 'greenhouse', board: 'gitlab' },
  { name: 'Atlassian', provider: 'greenhouse', board: 'atlassian' },
  { name: 'Shopify', provider: 'greenhouse', board: 'shopify' },
  { name: 'Figma', provider: 'ashby', board: 'figma' },
  { name: 'Canva', provider: 'greenhouse', board: 'canva' },
  { name: 'Retool', provider: 'greenhouse', board: 'retool' },
  { name: 'Airbyte', provider: 'greenhouse', board: 'airbyte' },
  { name: 'Temporal', provider: 'greenhouse', board: 'temporal' },
  { name: 'PlanetScale', provider: 'greenhouse', board: 'planetscale' },
  { name: 'Neon', provider: 'greenhouse', board: 'neon' },
  { name: 'Turso', provider: 'greenhouse', board: 'turso' },
  // SmartRecruiters public boards (verified via public Posting API)
  { name: 'SmartRecruiters', provider: 'smartrecruiters', board: 'SmartRecruiters' },
  { name: 'Publicis Groupe', provider: 'smartrecruiters', board: 'PublicisGroupe' },
  { name: 'Havas', provider: 'smartrecruiters', board: 'Havas' },
  { name: 'Dentsu', provider: 'smartrecruiters', board: 'dentsu' },
  { name: 'WPP', provider: 'smartrecruiters', board: 'WPP' },
  { name: 'Capgemini', provider: 'smartrecruiters', board: 'Capgemini' },
  { name: 'Atos', provider: 'smartrecruiters', board: 'Atos' },
  { name: 'Alstom', provider: 'smartrecruiters', board: 'Alstom' },
  // Big Tech & additional companies (Greenhouse/Lever/Ashby ATS boards)
  { name: 'Uber', provider: 'greenhouse', board: 'uber' },
  { name: 'DoorDash', provider: 'greenhouse', board: 'doordash' },
  { name: 'Plaid', provider: 'greenhouse', board: 'plaid' },
  { name: 'Brex', provider: 'greenhouse', board: 'brex' },
  { name: 'Discord', provider: 'greenhouse', board: 'discord' },
  { name: 'Webflow', provider: 'greenhouse', board: 'webflow' },
  { name: 'Airtable', provider: 'greenhouse', board: 'airtable' },
  { name: 'Rippling', provider: 'lever', board: 'rippling' },
  { name: 'Razorpay (Lever)', provider: 'lever', board: 'razorpay' },
  { name: 'CRED (Lever)', provider: 'lever', board: 'cred' },
  { name: 'Juspay', provider: 'lever', board: 'juspay' },
  { name: 'MoEngage', provider: 'greenhouse', board: 'moengage' },
  { name: 'Chargebee', provider: 'greenhouse', board: 'chargebee' },
  { name: 'Zoho', provider: 'greenhouse', board: 'zoho' },

];

/** Boards whose postings are especially relevant to the India market. */
export const INDIA_BOARDS = new Set([
  'postman', 'groww', 'zerodha', 'phonepe', 'razorpay', 'cred', 'meesho',
  'unacademy', 'physicswallah', 'swiggy', 'zomato', 'ola', 'freshworks',
  'browserstack', 'hasura', 'supabase',
  // Lever boards for India companies
  'juspay', 'moengage', 'chargebee', 'zoho',

]);

/**
 * Big-tech and large employer careers pages.
 * The web agent constructs a role-specific search URL by appending the query.
 */
export const CAREERS_PAGES = [
  // Global tech companies
  { name: 'Google', url: 'https://careers.google.com/jobs/results/?q=' },
  { name: 'Amazon', url: 'https://www.amazon.jobs/en/search?base_query=' },
  { name: 'Microsoft', url: 'https://jobs.microsoft.com/us/en/search#' },
  { name: 'Meta', url: 'https://www.metacareers.com/jobs?q=' },
  { name: 'Apple', url: 'https://jobs.apple.com/en-us/search?search=' },
  { name: 'Netflix', url: 'https://jobs.netflix.com/search?q=' },
  { name: 'Uber', url: 'https://www.uber.com/us/en/careers/list/?query=' },
  { name: 'Twitter/X', url: 'https://careers.x.com/en/roles' },
  { name: 'Salesforce', url: 'https://careers.salesforce.com/en/jobs/?search=' },
  { name: 'Adobe', url: 'https://careers.adobe.com/us/en/search-results?keywords=' },
  { name: 'IBM', url: 'https://www.ibm.com/careers/search?q=' },
  { name: 'Oracle', url: 'https://careers.oracle.com/jobs/#en/sites/jobsearch/requisitions?keyword=' },
  { name: 'SAP', url: 'https://jobs.sap.com/search/?q=' },

];
