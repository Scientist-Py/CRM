import type { Metadata } from "next";
import { LegalDocumentPage } from "../../components/LegalDocumentPage";

export const metadata: Metadata = {
  title: "User Data Deletion — Chapter One Cafe",
  description: "Instructions for requesting deletion of customer WhatsApp CRM data at Chapter One Cafe."
};

export default function DataDeletionPage() {
  return (
    <LegalDocumentPage
      title="User Data Deletion Instructions"
      subtitle="Follow these steps if you would like Chapter One Cafe to remove your customer profile and WhatsApp conversation records from our CRM system."
      lastUpdated="December 9, 2026"
      sections={[
        {
          heading: "1. How to Request Data Deletion",
          paragraphs: [
            "To verify ownership of your phone number and request deletion of your CRM records:"
          ],
          bullets: [
            "Send a WhatsApp message to Chapter One Cafe at +91 92593 82084 from the phone number associated with your record stating DELETE MY DATA.",
            "If you only want to stop promotional messages without deleting your support history, reply STOP or UNSUBSCRIBE instead."
          ]
        },
        {
          heading: "2. What Gets Deleted",
          paragraphs: [
            "Upon verifying your request via your WhatsApp phone number, authorized Chapter One Cafe staff will remove or anonymize your customer profile details, custom notes, labels, message history, and stored media attachments in our CRM (excluding records required to comply with applicable accounting or legal obligations)."
          ]
        },
        {
          heading: "3. Processing Time",
          paragraphs: [
            "Deletion and suppression requests are processed promptly, and you will receive a confirmation message on WhatsApp once completed."
          ]
        }
      ]}
    />
  );
}
