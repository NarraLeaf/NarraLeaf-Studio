/**
 * Sidechat's studio entry.
 *
 * One panel in the right dock, and the conversation it shows. The agent itself is this plugin's
 * own code: it calls the model through `app.privileged.agent.network` (main sends the request and
 * holds the credential), and it works on the project through `app.privileged.agent.tools` (main
 * carries each call through the same path an outside agent's takes, after asking the author in
 * the panel's inline approval card about a write).
 *
 * The panel is registered hidden. Nothing is sent anywhere, and no credential is asked for, until
 * the author opens it and connects a provider.
 */

import { WandSparkles } from "lucide-react";
import { PanelPosition, definePlugin } from "narraleaf-studio/plugin";
import { createSidechatTranslator } from "./messages";
import { SidechatSession } from "./session";
import { SidechatReferenceStore } from "./references";
import { SidechatPanel } from "./SidechatPanel";

const PLUGIN_ID = "narraleaf.sidechat";
const PANEL_ID = `${PLUGIN_ID}.panel`;

export default definePlugin({
    setup(app) {
        const tr = createSidechatTranslator(app);
        const session = new SidechatSession(app);
        const references = new SidechatReferenceStore();
        // Read when the panel first draws; a failure there is shown in the panel, not thrown.
        void session.load();

        const unregisterPanel = app.services.ui.panels.register({
            id: PANEL_ID,
            get title() {
                return tr.t("title");
            },
            icon: <WandSparkles size={16} />,
            position: PanelPosition.Right,
            component: () => <SidechatPanel app={app} session={session} references={references} />,
            defaultVisible: false,
            order: 650,
        });

        references.setActive(app.services.references.active());
        const stopActiveReference = app.services.references.onActiveChange(reference => {
            references.setActive(reference);
        });
        const stopQuote = app.services.references.onQuote(reference => {
            references.add(reference);
            app.services.ui.panels.show(PANEL_ID);
        });

        return () => {
            stopQuote();
            stopActiveReference();
            unregisterPanel();
            // A turn still running would keep calling tools for a panel nobody can see.
            session.dispose();
            references.dispose();
        };
    },
});
