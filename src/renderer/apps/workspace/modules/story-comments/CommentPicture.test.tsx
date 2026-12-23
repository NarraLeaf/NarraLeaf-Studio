// @vitest-environment jsdom
import { render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { splitTeamAttachments } from "@shared/types/team";

import { CommentPicture } from "./CommentPicture";

const readAvatar = vi.fn();
vi.mock("@/lib/team", () => ({ readAvatar: (...args: unknown[]) => readAvatar(...args) }));
vi.mock("../team/TeamProjectContext", () => ({
    useTeamProjectSurface: () => ({ remoteOrigin: "lore://s:1", state: { kind: "verified", project: { id: "p1" } } }),
}));

describe("a picture beside a comment", () => {
    it("is taken out of the words, wherever it stands in them", () => {
        expect(splitTeamAttachments("The hair\n\n[[attachment:3b75-a4]]")).toEqual({ text: "The hair", attachments: ["3b75-a4"] });
        expect(splitTeamAttachments("[[attachment:a]]")).toEqual({ text: "", attachments: ["a"] });
        expect(splitTeamAttachments(" as written ")).toEqual({ text: " as written ", attachments: [] });
    });

    it("is drawn from the project's server", async () => {
        readAvatar.mockResolvedValue("data:image/png;base64,AAAA");
        const { container } = render(<CommentPicture id="one" />);
        await waitFor(() => expect(container.querySelector("img")?.getAttribute("src")).toBe("data:image/png;base64,AAAA"));
        expect(readAvatar).toHaveBeenCalledWith("lore://s:1", "/api/team/v1/projects/p1/attachments/one");
    });

    it("says so when it cannot be read, and asks again the next time", async () => {
        readAvatar.mockReset().mockResolvedValue(null);
        const first = render(<CommentPicture id="two" />);
        await waitFor(() => expect(screen.getByText(/could not be read/)).toBeTruthy());
        first.unmount();
        render(<CommentPicture id="two" />);
        await waitFor(() => expect(readAvatar).toHaveBeenCalledTimes(2));
    });
});
