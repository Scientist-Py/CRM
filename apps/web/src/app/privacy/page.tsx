import type { Metadata } from "next";
import { LegalDocumentPage } from "../../components/LegalDocumentPage";

export const metadata: Metadata = {
  title: "Privacy Policy — Chapter One Cafe",
  description: "Privacy Policy for Chapter One Cafe WhatsApp communication and CRM."
};

export default function PrivacyPolicyPage() {
  return (
    <LegalDocumentPage
      title="Privacy Policy"
      subtitle="This Privacy Policy explains how Chapter One Cafe collects, uses, and protects customer information communicated through our official WhatsApp Business account (+91 92593 82084) via the Meta WhatsApp Cloud API."
      lastUpdated="December 9, 2026"
      sections={[
        {
          heading: "1. Information We Collect",
          paragraphs: [
            "When you message Chapter One Cafe on WhatsApp or opt in to receive order receipts and updates, we receive and store only the information necessary to assist you:"
          ],
          bullets: [
            "Your WhatsApp display name and phone number.",
            "Messages, replies, reactions, and media files (such as images, audio, or PDF documents) you send to or receive from Chapter One Cafe.",
            "Delivery and read status timestamps provided by the Meta WhatsApp Cloud API.",
            "Customer service notes, tags, and opt-in or opt-out preferences recorded by authorized cafe staff."
          ]
        },
        {
          heading: "2. How We Use Your Information",
          paragraphs: [
            "We use customer messaging records exclusively to provide responsive service and operate Chapter One Cafe customer communications:"
          ],
          bullets: [
            "Answering customer questions, table/order inquiries, and support requests.",
            "Sending transactional invoices, receipts, and order notifications.",
            "Sending promotional offers or cafe updates only when you have opted in."
          ]
        },
        {
          heading: "3. Opt-Out & Messaging Controls",
          paragraphs: [
            "You can opt out of promotional WhatsApp messages at any time by replying STOP or UNSUBSCRIBE to +91 92593 82084. Once received, your phone number is placed on our suppression list."
          ]
        },
        {
          heading: "4. Data Storage, Security & Sharing",
          paragraphs: [
            "Chapter One Cafe does not sell, rent, or trade your phone number or message history to third parties. Messages are transmitted through Meta Platforms, Inc. WhatsApp Cloud API in accordance with WhatsApp's terms and stored in access-controlled PostgreSQL databases and encrypted cloud storage accessible only to authorized cafe staff."
          ]
        },
        {
          heading: "5. Data Retention & Deletion Requests",
          paragraphs: [
            "We retain customer conversation records only as long as needed to provide customer support and maintain cafe service records. You may request deletion of your WhatsApp CRM records at any time by following our User Data Deletion instructions or messaging +91 92593 82084."
          ]
        }
      ]}
    />
  );
}
