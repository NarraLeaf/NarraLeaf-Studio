// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { openHelpTopic } from "./helpController";
import { HelpOverlay } from "./HelpOverlay";
import { HELP_TOPICS } from "./helpTopics";

const WITH_CLIP = HELP_TOPICS.find(topic => topic.clip)!.id;

afterEach(cleanup);

const enlarged = () => document.querySelector("[data-help-clip-enlarged]");
const press = (element: Element) => {
    fireEvent.mouseDown(element);
    fireEvent.mouseUp(element);
    fireEvent.click(element);
};

describe("a topic's recording", () => {
    it("enlarges over the window, and putting it away leaves the topic open", () => {
        render(<HelpOverlay />);
        act(() => openHelpTopic(WITH_CLIP));
        const popover = screen.getByRole("dialog");
        const open = () => press(popover.querySelector("button img")!.closest("button")!);

        open();
        expect(enlarged()).not.toBeNull();
        press(enlarged()!);
        expect(enlarged()).toBeNull();
        expect(popover.isConnected).toBe(true);

        open();
        fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
        expect(enlarged()).toBeNull();
        expect(popover.isConnected).toBe(true);
    });
});
