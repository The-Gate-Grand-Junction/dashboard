import type { DashboardConfig } from '@/types/dashboard';

const config: DashboardConfig = {
  "clientId": "a48bb3f00899e7a59f8d242432fb1867",
  "clientName": "The Gate: A Meeting Venue",
  "clientDomain": "thegategj.com",
  "clientEmail": "info@thegategj.com",
  "developerName": "Eric",
  // One shows at a time, by date. No maintenance date here: the "From Eric"
  // card shows it from the Pipeline's calendar, so it only changes in one place.
  "announcements": [
    {
      "message": "New on your website: pages load faster on phones, links you share now show a picture, and Our Core Values has icons.",
      "level": "success",
      "link": { "label": "See the icons", "url": "https://thegategj.com/about" },
      "showFrom": "2026-12-17",
      "showUntil": "2026-12-22"
    },
    {
      "message": "Eric's next maintenance day is in January. If you have meeting times or photos of the space to add, please send a message before then.",
      "level": "info",
      "link": { "label": "Contact Eric", "url": "/support" },
      "showFrom": "2026-12-23",
      "showUntil": "2026-12-31"
    }
  ],
  "enabledWidgets": [
    "siteAnalytics",
    "contentEditors"
  ],
  "tutorialVideos": [],
  "links": [
    {
      "label": "Live Site",
      "url": "https://thegategj.com",
      "emoji": "🌐"
    },
    {
      "label": "Sanity Studio",
      "url": "https://studio.thegategj.com",
      "emoji": "✏️",
      "description": "Edit your content"
    }
  ],
  "contentEditors": [
    {
      "label": "Site Settings",
      "documentType": "siteSettings"
    }
  ],
  "billing": {
    "enabled": true,
    "showPendingCharges": true,
    "showOfflineInvoices": true
  },
  "submissionKinds": [
    {
      "kind": "contact",
      "one": "inquiry",
      "many": "inquiries",
      "match": "contact|sales|inquir|enquir|quote|message"
    },
    {
      "kind": "donation",
      "one": "gift",
      "many": "gifts",
      "match": "^donation"
    }
  ],
  "reports": {
    "reviewCadence": "monthly"
  },
  "analytics": {
    "provider": "simple-analytics",
    "simpleAnalyticsId": "thegategj.com",
    "internalRoutes": [
      "/reports",
      "/analytics",
      "/billing",
      "/giving",
      "/messages",
      "/support",
      "/help"
    ],
    "conversionPage": "/contact"
  }
};

export default config;
