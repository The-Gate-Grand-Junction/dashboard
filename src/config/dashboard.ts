import type { DashboardConfig } from '@/types/dashboard';

const config: DashboardConfig = {
  "clientId": "a48bb3f00899e7a59f8d242432fb1867",
  "clientName": "The Gate: A Meeting Venue",
  "clientDomain": "thegategj.com",
  "clientEmail": "info@thegategj.com",
  "developerName": "Eric",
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
