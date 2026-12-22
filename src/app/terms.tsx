import {
  LegalPage,
  LegalParagraph,
  LegalSection,
  OPENFIT_CONTACT_EMAIL,
  OPENFIT_PROVIDER,
} from '@/components/legal-page';

export default function TermsScreen() {
  return (
    <LegalPage title="OpenFit Terms of Service" updated="December 22, 2026">
      <LegalSection title="Provider">
        <LegalParagraph>
          OpenFit is provided by {OPENFIT_PROVIDER}. Contact {OPENFIT_CONTACT_EMAIL} with support
          questions.
        </LegalParagraph>
      </LegalSection>

      <LegalSection title="Use of OpenFit">
        <LegalParagraph>
          OpenFit is a personal wellness utility that helps you read device health data from Apple Health on iPhone or Health Connect on Android. It also provides an offline exercise
          library and a device-local manual workout log. You can also
          import workout files, use Bluetooth heart-rate sensors, and connect your own wearable accounts where the server supports
          them. You are responsible for the Google, Apple, wearable, and device accounts you use with
          OpenFit and for the accuracy of entries you create.
        </LegalParagraph>
      </LegalSection>

      <LegalSection title="No Medical Advice">
        <LegalParagraph>
          OpenFit does not provide medical advice, diagnosis, or treatment. Do not use OpenFit as a
          substitute for professional medical advice or emergency care.
        </LegalParagraph>
      </LegalSection>

      <LegalSection title="User Permissions">
        <LegalParagraph>
          OpenFit accesses Health Connect and Apple Health data only after you grant permission. You
          can revoke access in Health Connect, Apple Health settings, or device settings.
          Wearable accounts require their own authorization. You can withdraw it using Disconnect in Wearables and apps or through the
          provider account.
        </LegalParagraph>
      </LegalSection>

      <LegalSection title="Third-Party Fitness Connections">
        <LegalParagraph>
          Connections to Oura, WHOOP, Withings, Polar, Wahoo and Garmin read your own data for your personal use. Strava, when
          available, is a connection only and imports nothing. The Garmin personal key is for your own data and non-commercial use.
          Availability does not mean that a
          provider endorses, sponsors, or is affiliated with OpenFit. Provider services are governed
          by their own terms, privacy notices, availability, account requirements, and approvals.
        </LegalParagraph>
        <LegalParagraph>
          Strava API materials and data must not be used with AI exports or any
          AI system, or combined with device health, Garmin, manual workout data, or other
          customer data. Provider credentials remain encrypted in the per-user server agent
          and are not returned to the app.
        </LegalParagraph>
        <LegalParagraph>
          To the fullest extent permitted by law, third-party providers make no warranties through
          these Terms, including implied warranties of merchantability, fitness for a particular
          purpose, or non-infringement, and are not liable through these Terms for consequential,
          special, punitive, or indirect damages. OpenFit, not the provider, is responsible for
          support for the OpenFit integration.
        </LegalParagraph>
      </LegalSection>

      <LegalSection title="Availability">
        <LegalParagraph>
          OpenFit may change, pause, or stop features as the product evolves or as third-party APIs
          change. Health data availability depends on Health Connect, Apple Health, your devices, and
          the permissions you grant. Garmin requires acceptance into the Garmin Connect Developer
          Program. Strava remains disabled unless the operator receives written Strava clearance
          expressly permitting this use under the API Policy effective June 1, 2026. Credentials or
          an in-app provider card do not guarantee that either connection is active or approved.
        </LegalParagraph>
      </LegalSection>

      <LegalSection title="Privacy">
        <LegalParagraph>
          The OpenFit Privacy Policy explains what data OpenFit accesses and how it is used.
        </LegalParagraph>
      </LegalSection>
    </LegalPage>
  );
}
