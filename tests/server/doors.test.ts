import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Who may walk through each door of the system is decided where the door is: the first thing a page,
 * a route or an action does. These tests read the source, so a door added tomorrow that forgets to
 * ask, or asks the wrong keeper, fails here before anyone walks through it.
 *
 * Three sides, three keepers:
 *   the office          `requireActor`  a signed-in person of the office; a clerk is turned back
 *   the follow-up app   `requireInApp`  the same people, and the clerk kept to that app
 *   a broker's page     the link        nobody is signed in; the link is looked up every time
 */

const root = join(process.cwd(), "src/app");

function sources(folder: string): string[] {
  return readdirSync(folder).flatMap((name) => {
    const path = join(folder, name);
    return statSync(path).isDirectory() ? sources(path) : /\.tsx?$/.test(path) ? [path] : [];
  });
}

interface Source {
  /** Relative to `src/app`. */
  path: string;
  text: string;
}

const all: Source[] = sources(root).map((path) => ({ path: path.slice(root.length + 1), text: readFileSync(path, "utf8") }));
const under = (folder: string): Source[] => all.filter((file) => file.path.startsWith(`${folder}/`));
/** A file a browser reaches by itself: a page, a layout around pages, a route, or the actions a form sends to. */
const isDoor = (file: Source): boolean => /(^|\/)(page|layout)\.tsx$|(^|\/)route\.tsx?$|(^|\/)actions\.ts$/.test(file.path);
const calls = (text: string, name: string): boolean => new RegExp(`\\b${name}\\(`).test(text);
const paths = (files: Source[]): string[] => files.map((file) => file.path).sort();

/** The functions a file exports, each with the text of its own body. */
function exported(text: string): { name: string; body: string }[] {
  const starts = [...text.matchAll(/^export (?:default )?(?:async )?function (\w+)/gm)];
  return starts.map((match, index) => ({ name: match[1]!, body: text.slice(match.index, starts[index + 1]?.index ?? text.length) }));
}

describe("the doors of the system", () => {
  it("are on three sides and a few public ones, and no other", () => {
    const top = [...new Set(all.filter(isDoor).map((file) => file.path.split("/")[0]!))].sort();
    // A new folder here is a new way in: decide who keeps it, and add it to the tests below.
    expect(top).toEqual(["(app)", "api", "app", "b", "layout.tsx", "login", "s"]);
    expect(paths(under("api").filter(isDoor))).toEqual(["api/wa/webhook/route.ts"]);
  });
});

describe("the office", () => {
  const office = under("(app)");
  // A person's own account: the session itself is the key, whoever they are. A page that only sends on.
  const OWN_KEEPER = ["(app)/account/actions.ts", "(app)/projects/page.tsx"];

  it("asks who is there at every door", () => {
    const silent = office.filter(isDoor).filter((file) => !calls(file.text, "requireActor"));
    expect(paths(silent)).toEqual(OWN_KEEPER);
    expect(office.find((file) => file.path === "(app)/account/actions.ts")!.text).toMatch(/\bcurrentSession\(\)/);
    expect(office.find((file) => file.path === "(app)/projects/page.tsx")!.text).toMatch(/redirect\("\/clients"\)/);
  });

  it("asks at every action, each time it is sent", () => {
    for (const file of office.filter((one) => /(^|\/)actions\.ts$/.test(one.path) && !OWN_KEEPER.includes(one.path))) {
      // An action asks by itself, or through a helper of its own file that asks before it runs anything.
      const helpers = [...file.text.matchAll(/^(?:async )?function (\w+)\([\s\S]*?^}/gm)].filter((match) => calls(match[0], "requireActor")).map((match) => match[1]!);
      const asks = (body: string) => calls(body, "requireActor") || helpers.some((helper) => calls(body, helper));
      const open = exported(file.text).filter((action) => !asks(action.body));
      expect(open.map((action) => action.name), file.path).toEqual([]);
    }
  });

  it("opens no door to someone kept to the follow-up app", () => {
    // `requireInApp`, or `requireActor(…, "follow")`, lets a clerk through. Nothing of the office does.
    const widened = office.filter((file) => calls(file.text, "requireInApp") || /requireActor\([^)]*"follow"/.test(file.text) || calls(file.text, "followScope"));
    expect(paths(widened)).toEqual([]);
  });
});

describe("the follow-up app", () => {
  const app = under("app");

  it("asks who is there at every door, by its own keeper", () => {
    const doors = app.filter(isDoor);
    expect(doors.length).toBeGreaterThanOrEqual(9);
    expect(paths(doors.filter((file) => !calls(file.text, "requireInApp")))).toEqual([]);
    // The office's keeper would turn a clerk back from their own app, and a bare session would let anyone in.
    expect(paths(app.filter((file) => calls(file.text, "requireActor") || calls(file.text, "currentSession")))).toEqual([]);
  });

  it("asks at every action, and names the right it needs", () => {
    const rights: Record<string, string> = {};
    for (const file of app.filter((one) => /(^|\/)actions\.ts$/.test(one.path))) {
      for (const action of exported(file.text)) {
        const asked = action.body.match(/await requireInApp\("([a-z.]+)"\)/);
        expect(asked, `${file.path} ${action.name}`).not.toBeNull();
        rights[action.name] = asked![1]!;
      }
    }
    expect(rights).toEqual({
      // Working a request.
      addRequest: "follow.work",
      saveFollow: "follow.work",
      endFollow: "follow.work",
      reopen: "follow.work",
      take: "follow.work",
      attach: "follow.work",
      // The manager's alone.
      assign: "follow.assign",
      tieBroker: "broker.manage",
      addBroker: "broker.manage",
      editBroker: "broker.manage",
      switchBroker: "broker.manage",
      renewLink: "broker.manage",
      tieLoose: "broker.manage",
    });
  });

  it("keeps a person to the requests they may see wherever one is read or changed", () => {
    const text = (path: string) => app.find((file) => file.path === path)!.text;
    // Every service that takes a request's number is handed what the person may see.
    for (const action of exported(text("app/actions.ts"))) {
      const scoped = /\b(logFollow|closeFollow|reopenFollow|takeRequest|addFollowFile)\(/.test(action.body);
      if (scoped) expect(action.body, action.name).toMatch(/seen: followScope\(actor\)/);
    }
    expect(text("app/page.tsx")).toMatch(/followScope\(me\)/);
    expect(text("app/[id]/page.tsx")).toMatch(/getFollow\(db, clientId, followScope\(me\)\)/);
    expect(text("app/files/[id]/route.ts")).toMatch(/openFollowFile\(await getDb\(\), \{ fileId, actor, seen: followScope\(actor\) \}\)/);
    // No screen of the app reads a request around that: the list, one request and one file are the only readers.
    const readers = app.filter((file) => /\b(listFollow|getFollow|endedCount|openFollowFile)\(/.test(file.text));
    expect(paths(readers)).toEqual(["app/[id]/page.tsx", "app/files/[id]/route.ts", "app/page.tsx"]);
    for (const file of readers) {
      const reads = [...file.text.matchAll(/\b(listFollow|getFollow|endedCount|openFollowFile)\(([^;]*);/g)];
      expect(reads.length, file.path).toBeGreaterThan(0);
      for (const read of reads) expect(read[0], file.path).toMatch(/\bseen\b|followScope\(/);
    }
    // And none of them reaches the office's own readers of a file: its card, its papers, its deals.
    const reaching = app.filter((file) => /from "@\/server\/(clients|deals|documents|credit|messages\/(?!request")|inbox|lenders|projects|audit)/.test(file.text));
    expect(paths(reaching)).toEqual([]);
  });

  it("shows the screens of the brokers and of giving requests out to the manager alone", () => {
    const text = (path: string) => app.find((file) => file.path === path)!.text;
    expect(text("app/brokers/page.tsx")).toMatch(/await requireInApp\("broker\.manage"\)/);
    expect(text("app/new/page.tsx")).toMatch(/await requireInApp\("follow\.work"\)/);
    expect(text("app/files/[id]/route.ts")).toMatch(/await requireInApp\("follow\.work"\)/);
    // The links to brokers are read only where the manager's right was asked.
    expect(paths(app.filter((file) => /\b(listBrokers|linkSecret|brokerToken)\b/.test(file.text)))).toEqual(["app/brokers/actions.ts", "app/brokers/page.tsx"]);
  });
});

describe("a broker's page", () => {
  const side = under("b");

  it("has no one signed in, and looks the link up at every door", () => {
    expect(paths(side.filter((file) => calls(file.text, "requireActor") || calls(file.text, "requireInApp") || calls(file.text, "currentSession") || calls(file.text, "followScope")))).toEqual([]);
    const pages = side.filter((file) => /(^|\/)(page|layout)\.tsx$/.test(file.path));
    expect(pages.length).toBeGreaterThanOrEqual(4);
    for (const page of pages) {
      expect(calls(page.text, "brokerOf") || calls(page.text, "openBroker"), page.path).toBe(true);
      // A link that opens no one shows nothing of anyone's.
      if (/page\.tsx$/.test(page.path)) expect(page.text, page.path).toMatch(/if \(!(broker|\(await brokerOf\(token\)\))\) return null;/);
    }
    // The one route under it reads nothing: it says the address back, when the address has the shape of a link.
    expect(paths(side.filter((file) => /route\.tsx?$/.test(file.path)))).toEqual(["b/[token]/app.webmanifest/route.ts"]);
    const manifest = side.find((file) => file.path === "b/[token]/app.webmanifest/route.ts")!.text;
    expect(manifest).toMatch(/if \(!BROKER_TOKEN\.test\(token\)\) return new Response\(null, \{ status: 404 \}\)/);
    expect(manifest).not.toMatch(/getDb|@\/server/);
  });

  it("sends everything through the link, looked up again each time", () => {
    const actions = side.find((file) => file.path === "b/[token]/actions.ts")!.text;
    const sent = exported(actions);
    expect(sent.map((action) => action.name)).toEqual(["submitRequest", "sayToOffice", "sendFile"]);
    for (const action of sent) expect(calls(action.body, "fromLink"), action.name).toBe(true);
    // The link is checked before the database is opened, and a link that opens no one sends nothing.
    const gate = actions.slice(actions.indexOf("async function fromLink"), actions.indexOf("const idOf"));
    expect(gate.indexOf("BROKER_TOKEN.test(token)")).toBeGreaterThan(0);
    expect(gate.indexOf("BROKER_TOKEN.test(token)")).toBeLessThan(gate.indexOf("getDb()"));
    expect(gate).toMatch(/const broker = await openBroker\(db, \{ token \}\);\s+if \(!broker\) return \{ error: "LINK_CLOSED" \};/);
    expect(gate.indexOf("if (!broker)")).toBeLessThan(gate.indexOf("await run("));
  });

  it("reaches only the services that keep a broker to their own requests", () => {
    const reached = new Set(side.flatMap((file) => [...file.text.matchAll(/from "(@\/server\/[^"]+)"/g)].map((match) => match[1]!)));
    // The portal and its gate take the broker a link opened. Nothing here lists brokers, reads a client's file, or opens a paper.
    expect([...reached].sort()).toEqual(["@/server/auth/request", "@/server/brokers/gate", "@/server/brokers/portal", "@/server/db/client", "@/server/shared/errors"]);
    const fromRequest = side.flatMap((file) => [...file.text.matchAll(/import \{([^}]+)\} from "@\/server\/auth\/request"/g)].map((match) => match[1]!.trim()));
    expect(fromRequest).toEqual(["requestOrigin"]);
  });

  it("shows no file's contents: nothing under it links to a kept file", () => {
    expect(paths(side.filter((file) => /\/files\/|openPaperFile|openFollowFile|fileBlobs/.test(file.text)))).toEqual([]);
  });
});

describe("the services a broker's link reaches", () => {
  const portal = readFileSync(join(process.cwd(), "src/server/brokers/portal.ts"), "utf8");

  it("read a client's file only together with the broker's own number", () => {
    // Every query on the files in the portal names the broker: there is no reading a file by its number alone.
    const reads = [...portal.matchAll(/\.from\(clients\)\s*\.where\(([^\n]*)/g)].map((match) => match[1]!);
    expect(reads.length).toBeGreaterThanOrEqual(3);
    for (const where of reads) expect(where).toMatch(/eq\(clients\.brokerId, (args\.)?broker\.id\)/);
    // The talk is read by the broker's number too, so a request that changed hands shows its new broker nothing of the old talk.
    const lines = [...portal.matchAll(/\.from\(notes\)\s*\.where\(\s*([\s\S]*?)\)\s*\.orderBy|\.from\(notes\)\s*\.where\(([^\n]*)/g)].map((match) => match[1] ?? match[2]!);
    expect(lines.length).toBeGreaterThanOrEqual(3);
    for (const where of lines) expect(where).toMatch(/eq\(notes\.brokerId, (args\.)?broker\.id\)/);
  });

  it("never hand a number, a file number or a paper back", () => {
    expect(portal).not.toMatch(/clients\.phone|clients\.fileNo|clients\.nextStep|clients\.ownerId|clients\.nationalId|fileBlobs|openPaperFile/);
  });
});
