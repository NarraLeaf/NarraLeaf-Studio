import { Inbox } from "lucide-react";
import { translate } from "@/lib/i18n";
import { PanelModule } from "../types";
import { PanelPosition } from "../../registry/types";
import { NotificationsPanel } from "./NotificationsPanel";

export const NOTIFICATIONS_PANEL_ID = "narraleaf-studio:notifications";

/**
 * Right-dock workspace notifications: the persisted toast history with one-click clear.
 *
 * Named for its scope, not its source: these are the messages this workspace has raised - saves,
 * builds, imports - as opposed to the Team bell in the title bar, which is other people's mentions
 * and replies. It keeps a tray glyph rather than a bell so the two never read as one inbox.
 */
export const notificationsPanelModule: PanelModule = {
    metadata: {
        id: NOTIFICATIONS_PANEL_ID,
        // Resolved lazily on read (module registration runs after i18n init).
        titleKey: "placeholders.moduleTitles.notifications",
        get title() {
            return translate("placeholders.moduleTitles.notifications");
        },
        icon: <Inbox className="w-4 h-4" />,
        position: PanelPosition.Right,
        defaultVisible: false,
        order: 30,
    },
    component: NotificationsPanel,
};
