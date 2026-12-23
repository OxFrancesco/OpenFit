import { LegalPage, LegalParagraph, LegalSection, OPENFIT_CONTACT_EMAIL, OPENFIT_PROVIDER } from '@/components/legal-page';

export default function PrivacyPolicyScreen() {
  return <LegalPage title="OpenFit Privacy Policy" updated="December 22, 2026">
    <LegalSection title="Who we are">
      <LegalParagraph>OpenFit is provided by {OPENFIT_PROVIDER}. Contact {OPENFIT_CONTACT_EMAIL} for privacy questions or deletion requests.</LegalParagraph>
    </LegalSection>
    <LegalSection title="Accounts">
      <LegalParagraph>Clerk manages email verification, optional Google sign-in, account profiles and sessions. Google sign-in requests basic identity permissions only. OpenFit no longer requests Google Health API access. Native session credentials use secure platform storage; web sessions use Clerk-managed browser cookies.</LegalParagraph>
    </LegalSection>
    <LegalSection title="Device health">
      <LegalParagraph>With your permission, OpenFit reads activity, workouts, sleep, heart, blood pressure, temperature and body measurements, and nutrition records from Apple Health on iPhone or Health Connect on Android. You choose which data types to allow. OpenFit uses these records for dashboard cards, date ranges and widgets. It does not write records to either health store. On Android, OpenFit also asks Health Connect for background read access so home-screen widgets can refresh today&apos;s totals while the app is closed; you can decline this and widgets will update whenever you open OpenFit.</LegalParagraph>
      <LegalParagraph>Health records from Apple Health and Health Connect are processed on your phone and held in memory while the app runs. Widget summaries and preferences are stored locally. The web app cannot read your phone&apos;s health records, and OpenFit does not automatically upload or sync these records to a server.</LegalParagraph>
      <LegalParagraph>OpenFit keeps the numbers it last showed in its private cache folder on your phone, so it can show them at once when you open it. They are not uploaded or included in phone backups.</LegalParagraph>
      <LegalParagraph>Signing out or selecting Disconnect device health clears the health cache and widget summaries. This does not delete records in Apple Health or Health Connect. Revoke permissions in the Health app or Health Connect settings to stop operating-system access. Preferences remain until you clear app data or uninstall the app.</LegalParagraph>
    </LegalSection>
    <LegalSection title="Markdown export">
      <LegalParagraph>Backup and export in Settings can create a Markdown file containing 30 days of available device health, all gym logs saved on this device, daily goals and a suggested AI prompt. The file is created locally. OpenFit does not send it to an AI provider. You decide where to save or share it, and the service you choose handles that copy under its own policy.</LegalParagraph>
      <LegalParagraph>Data that OpenFit reads directly from Oura, WHOOP, Withings or Wahoo is left out of this file. Records that those brands wrote to Apple Health or Health Connect are included with your other device health.</LegalParagraph>
      <LegalParagraph>The built-in coach has been removed. Messages it stored are deleted when they are 90 days old, the next time your account&apos;s storage is active. Deleting your account removes them immediately. OpenFit is a wellness utility and does not provide medical advice, diagnosis or treatment.</LegalParagraph>
    </LegalSection>
    <LegalSection title="Manual workouts">
      <LegalParagraph>The exercise library and gym log work locally. Exercise names, dates, sets, repetitions, weights and notes stay in SQLite on the phone or browser storage on web. They are not automatically sent to an AI or fitness provider. Signing out does not erase them. Delete entries in History or clear app or site data. Settings can save these entries to a backup file that you keep.</LegalParagraph>
    </LegalSection>
    <LegalSection title="Workout schedule import">
      <LegalParagraph>When you select Import plan, OpenFit sends only the text and photo or PDF you submit to OpenRouter. OpenAI GPT-6 Luna reads and translates the schedule; TypeSafe JEV matches the extracted exercises to OpenFit&apos;s catalog. OpenRouter and the model providers process that content under their own policies. Device health records and existing workout logs are not included.</LegalParagraph>
      <LegalParagraph>You can review and change exercise matches before saving. Saved schedules stay on this device or in this browser. Signing out does not erase them. Clear app or site data to remove the saved schedule. OpenFit does not save the uploaded source file on its server.</LegalParagraph>
    </LegalSection>
    <LegalSection title="Files and Bluetooth sensors">
      <LegalParagraph>Workout files you import are read on this device. OpenFit keeps the summary, such as sport, time, distance and heart rate, and not the route. When you record with a Bluetooth heart-rate sensor, OpenFit saves the time, average and maximum. Neither is uploaded. Delete them in Workouts, History. On Android 11 and older the system asks for location permission to find sensors; OpenFit does not read your location.</LegalParagraph>
    </LegalSection>
    <LegalSection title="Connected wearable accounts">
      <LegalParagraph>If you connect Oura, WHOOP, Withings, Polar, Wahoo or Garmin, you approve what OpenFit may read with that company. Depending on the brand this includes workouts, sleep, heart, blood pressure and body measurements, and daily activity. The OpenFit server on Cloudflare requests the data, passes it to your device and does not store it. Your device keeps the imported records. WHOOP records older than one day are deleted the next time you open OpenFit, and read again.</LegalParagraph>
      <LegalParagraph>The server stores your access credentials encrypted, with the connection date, the account label and the permissions you granted. Credentials are never sent to the app. Not every connection is available on every server. A connection does not mean that the company endorses OpenFit.</LegalParagraph>
      <LegalParagraph>Disconnect asks the company to end access, then deletes the credentials and the imported records on this device. If the company does not confirm, you can end access in its own settings and choose Remove from OpenFit. Signing out also deletes imported records from the device; they return when you sign in and update.</LegalParagraph>
      <LegalParagraph>Strava is off unless Strava has approved this use in writing. OpenFit imports no Strava activities and does not use Strava data with AI. If Strava is enabled, Strava-related personal data is deleted within 30 days of a deletion request, revocation or account deletion unless the law requires longer.</LegalParagraph>
    </LegalSection>
    <LegalSection title="Sharing and deletion">
      <LegalParagraph>We do not sell personal or health data, share health data with advertisers, or use it to train general-purpose AI models. Clerk handles authentication; Cloudflare handles account services.</LegalParagraph>
      <LegalParagraph>To delete your account, open Account and choose Delete account. OpenFit asks connected companies to end access, erases your data on the server and removes your sign-in. If a company does not confirm, the app tells you which one. Workouts on your device stay until you delete them or clear app data. You can also write to {OPENFIT_CONTACT_EMAIL} from the account email.</LegalParagraph>
      <LegalParagraph>On upgrade, OpenFit removes locally stored legacy Google credentials. The server no longer uses Google Health credentials and removes retired credentials when an existing account agent is opened.</LegalParagraph>
    </LegalSection>
    <LegalSection title="Children and changes">
      <LegalParagraph>OpenFit is not intended for children under 13. We update this policy when data handling changes; the effective date appears above.</LegalParagraph>
    </LegalSection>
  </LegalPage>;
}
