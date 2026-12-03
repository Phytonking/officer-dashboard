import { AdvancedSettings } from './SetupPage';
import SettingsView from '../views/SettingsView';
import { Gate } from '../shell/Gate';
import type { HelloMedia } from '../onboarding/WelcomeIntro';

/**
 * While organization setup is unfinished the owner may only stay here on Advanced
 * (lib/session.ts), so only that section shows, pinned open: closing it would drop the
 * `#fragment` and the next session check would send the owner back to /org-setup.
 * `helloMedia`: the hello screen's video and poster, for Advanced › Replay welcome intro (settings.astro). */
export default function SettingsPage({ helloMedia }: { helloMedia?: HelloMedia }) {
  return <Gate label="settings">{(me) => me.isOwner && me.orgSetupRequired ? <AdvancedSettings me={me} pinned /> : <SettingsView me={me} helloMedia={helloMedia} />}</Gate>;
}
