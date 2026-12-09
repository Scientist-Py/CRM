import type { Metadata } from "next";
import { LegalDocumentPage } from "../../components/LegalDocumentPage";

export const metadata: Metadata = {
  title: "Terms of Service — Chapter One Cafe",
  description: "Terms of Service for Chapter One Cafe WhatsApp customer messaging."
};

export default function TermsOfServicePage() {
  return (
    <LegalDocumentPage
      title="Terms of Service"
      subtitle="These Terms govern customer messaging and support communications operated by Chapter One Cafe via WhatsApp (+91 92593 82084)."
      lastUpdated="December 9, 2026"
      sections={[
        {
          heading: "1. Messaging Purpose",
          paragraphs: [
            "Chapter One Cafe uses WhatsApp Business Cloud API solely for direct customer service, order and billing notifications, and consented promotional updates for Chapter One Cafe guests."
          ]
        },
        {
          heading: "2. Customer Consent & Opt-Out",
          paragraphs: [
            "Promotional messages are sent only to customers who have opted in. Replying STOP or UNSUBSCRIBE at any time opts your phone number out of marketing campaigns."
          ]
        },
        {
          heading: "3. Staff Access & Acceptable Use",
          paragraphs: [
            "Access to the internal Chapter One Cafe CRM dashboard is restricted to authorized cafe personnel with role-based permissions. Unauthorized access, automated scraping, or misuse of customer records is strictly prohibited."
          ]
        },
        {
          heading: "4. Platform Compliance",
          paragraphs: [
            "All messaging through this application is subject to Meta Platforms, Inc. WhatsApp Business Messaging Policies, including the 24-hour customer service window and approved message template requirements."
          ]
        }
      ]}
    />
  );
}
