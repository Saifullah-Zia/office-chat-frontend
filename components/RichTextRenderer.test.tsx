import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import RichTextRenderer from "./RichTextRenderer";

const html = (content: string, me?: string) =>
  render(<RichTextRenderer content={content} currentUserName={me} />).container;

describe("message formatting", () => {
  it("bold, italic, strikethrough and code", () => {
    const c = html("**bold** *italic* ~gone~ `x = 1`");
    expect(c.querySelector("strong")?.textContent).toBe("bold");
    expect(c.querySelector("em")?.textContent).toBe("italic");
    expect(c.querySelector("s")?.textContent).toBe("gone");
    expect(c.querySelector("code")?.textContent).toBe("x = 1");
  });

  it("keeps plain text as text (no HTML injection)", () => {
    const c = html('<img src=x onerror="alert(1)"> hi');
    expect(c.querySelector("img")).toBeNull();
    expect(c.textContent).toContain('<img src=x onerror="alert(1)"> hi');
  });

  it("links open in a new tab, safely", () => {
    const a = html("see https://example.com/page").querySelector("a")!;
    expect(a.getAttribute("href")).toBe("https://example.com/page");
    expect(a.getAttribute("target")).toBe("_blank");
    expect(a.getAttribute("rel")).toContain("noopener");
  });

  it("only http(s) becomes a link", () => {
    expect(html("javascript:alert(1)").querySelector("a")).toBeNull();
  });

  it("code blocks keep their text and language", () => {
    const c = html("```js\nconst a = 1;\n```");
    expect(c.textContent).toContain("const a = 1;");
    expect(c.textContent?.toLowerCase()).toContain("js");
  });

  it("@mentions: me and @all are highlighted, others are not", () => {
    const c = html("hi @Saif and @Ahmed, @all please check", "Saif Ali");
    const mentions = [...c.querySelectorAll(".rt-mention")];
    const byText = Object.fromEntries(mentions.map((m) => [m.textContent, m.className]));
    expect(byText["@Saif"]).toContain("rt-mention--highlight");
    expect(byText["@all"]).toContain("rt-mention--highlight");
    expect(byText["@Ahmed,"] ?? byText["@Ahmed"]).not.toContain("rt-mention--highlight");
  });

  it("an email address is not a mention", () => {
    const c = html("write to saif@example.com");
    expect(c.querySelector(".rt-mention")).toBeNull();
    expect(c.textContent).toContain("saif@example.com");
  });
});
