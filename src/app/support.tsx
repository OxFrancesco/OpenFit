import {
  LegalBullet,
  LegalPage,
  LegalParagraph,
  LegalSection,
  OPENFIT_CONTACT_EMAIL,
} from '@/components/legal-page';

export default function SupportScreen() {
  return (
    <LegalPage title="OpenFit Support" updated="December 22, 2026">
      <LegalSection title="Contact">
        <LegalParagraph>Email: {OPENFIT_CONTACT_EMAIL}</LegalParagraph>
      </LegalSection>

      <LegalSection title="What OpenFit Does">
        <LegalParagraph>
          OpenFit is a gym log with plans and history that also shows health data from your phone and wearables in a dashboard and
          home-screen widgets.
        </LegalParagraph>
      </LegalSection>

      <LegalSection title="Common Questions">
        <LegalBullet>
          My watch or ring does not show up: turn on Apple Health or Health Connect sync in the brand&apos;s own app, then allow OpenFit to
          read it from the Health tab. Data the brand does not share stays empty.
        </LegalBullet>
        <LegalBullet>
          Connect an account directly: open Workouts and tap the watch icon. It lists what this server supports, what still has to be
          set up, and what needs the company&apos;s approval.
        </LegalBullet>
        <LegalBullet>
          Import a workout: export a FIT, TCX or GPX file from the brand&apos;s app or website, then choose Import under Wearables and apps.
        </LegalBullet>
        <LegalBullet>
          A heart-rate sensor is not found: wear it so it switches on, close other apps that use it, and turn on heart-rate broadcast
          if it is a watch.
        </LegalBullet>
        <LegalBullet>
          Change phones: save a backup in Settings, then restore it on the new phone. Connected accounts have to be connected again.
        </LegalBullet>
        <LegalBullet>
          Disconnect: use Settings for Apple Health or Health Connect, and Wearables and apps for accounts. If a company does not
          confirm that access ended, remove OpenFit in its own settings, then choose Remove from OpenFit.
        </LegalBullet>
        <LegalBullet>
          Medical advice: OpenFit is a personal wellness utility, not a medical device. It does not provide medical advice, diagnosis,
          or treatment.
        </LegalBullet>
      </LegalSection>

      <LegalSection title="Data Deletion">
        <LegalParagraph>
          Open Account and choose Delete account to remove your account and everything stored on the server. Workouts and imported files
          are only on your device: delete them in History, or clear app or site data. If you cannot sign in, email{' '}
          {OPENFIT_CONTACT_EMAIL} from the account email with the subject OpenFit data deletion request.
        </LegalParagraph>
      </LegalSection>
    </LegalPage>
  );
}
