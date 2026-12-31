import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Who may walk through each door of the system is decided where the door is: the first thing a page,
 * a route or an action does. These tests read the source, so a door added tomorrow that forgets to
 * ask, or asks the wrong keeper, fails here before anyone walks through it.
 *
 * Three sides, three keepers:
 *   the office          `requireActor`   a signed-in person of the office; a clerk is turned back
 *   the follow-up app   `requireInApp`   the same people, and the clerk kept to that app
 *   a broker's side     `requireBroker`  a signed-in broker, by a session no door of the office reads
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

/** The names a set of files takes from one module of the server, whatever the file. */
const taken = (files: Source[], module: string): string[] =>
  [...new Set(files.flatMap((file) => [...file.text.matchAll(new RegExp(`import (?:type )?\\{([^}]+)\\} from "${module}"`, "g"))].flatMap((match) => match[1]!.split(",").map((name) => name.trim().replace(/^type /, "")))))].sort();
/** The modules of the server a set of files reaches. */
const reachedBy = (files: Source[]): string[] => [...new Set(files.flatMap((file) => [...file.text.matchAll(/from "(@\/server\/[^"]+)"/g)].map((match) => match[1]!)))].sort();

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
      inviteAgain: "broker.manage",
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
    // Brokers' invitations are made and read only where the manager's right was asked.
    expect(paths(app.filter((file) => /\b(listBrokers|linkSecret|inviteBroker|inviteToken|createBroker|updateBroker)\b/.test(file.text)))).toEqual(["app/brokers/actions.ts", "app/brokers/page.tsx"]);
    // And nothing of the office's app touches a broker's door: their password and their sessions are theirs.
    expect(paths(app.filter((file) => /@\/server\/brokers\/(access|gate)/.test(file.text)))).toEqual([]);
  });
});

describe("a broker's side", () => {
  const side = under("b");
  const inside = under("b/(in)");
  const door = under("b/(door)");

  it("is the brokers' own: nothing of it asks the office's keepers or reads a session of the office", () => {
    expect(paths(side.filter((file) => calls(file.text, "requireActor") || calls(file.text, "requireInApp") || calls(file.text, "currentSession") || calls(file.text, "followScope")))).toEqual([]);
    // Every door of it is behind the sign-in or at it: the roof and the manifest are the only others.
    expect(paths(side.filter(isDoor).filter((file) => !inside.includes(file) && !door.includes(file)))).toEqual(["b/app.webmanifest/route.ts", "b/layout.tsx"]);
  });

  it("asks who is signed in at every page behind the door, before anything is read", () => {
    const doors = inside.filter(isDoor);
    expect(paths(doors)).toEqual(["b/(in)/actions.ts", "b/(in)/layout.tsx", "b/(in)/me/page.tsx", "b/(in)/new/page.tsx", "b/(in)/page.tsx", "b/(in)/r/[id]/page.tsx"]);
    expect(paths(doors.filter((file) => !calls(file.text, "requireBroker")))).toEqual([]);
    for (const page of doors.filter((file) => /(page|layout)\.tsx$/.test(file.path))) {
      const [shown] = exported(page.text).filter((one) => /^export default/.test(one.body));
      expect(shown, page.path).toBeDefined();
      const asked = shown!.body.indexOf("await requireBroker()");
      expect(asked, page.path).toBeGreaterThan(0);
      // The database is opened only once the keeper has answered.
      const opened = shown!.body.indexOf("getDb()");
      if (opened >= 0) expect(asked, page.path).toBeLessThan(opened);
    }
    // No page behind the door settles for the softer question that sends nobody away.
    expect(paths(inside.filter((file) => calls(file.text, "currentBroker")))).toEqual([]);
  });

  it("asks at every action, each time it is sent", () => {
    const actions = inside.find((file) => file.path === "b/(in)/actions.ts")!.text;
    const sent = exported(actions);
    expect(sent.map((action) => action.name)).toEqual(["submitRequest", "sayToOffice", "sendFile", "changePassword", "leave"]);
    // An action asks by itself, or through the helper of its file, which asks before it opens the database or runs anything.
    const gate = actions.slice(actions.indexOf("async function asBroker"), actions.indexOf("const idOf"));
    const asked = gate.indexOf("await requireBroker()");
    expect(asked).toBeGreaterThan(0);
    expect(asked).toBeLessThan(gate.indexOf("getDb()"));
    expect(asked).toBeLessThan(gate.indexOf("await run("));
    for (const action of sent) expect(calls(action.body, "requireBroker") || calls(action.body, "asBroker"), action.name).toBe(true);
    // One that asks by itself asks first: before the kind of build, the form, the cookie or the database is looked at.
    for (const action of sent.filter((one) => calls(one.body, "requireBroker"))) {
      const first = action.body.indexOf("await requireBroker()");
      for (const next of ["dataMode()", "getDb()", "formData.get(", "safeParse(", "brokerSessionToken()"]) {
        const at = action.body.indexOf(next);
        if (at >= 0) expect(first, `${action.name} ${next}`).toBeLessThan(at);
      }
    }
  });

  it("keeps the door open to a visitor with no session, and reads nothing there but who an invitation is for", () => {
    expect(paths(door.filter(isDoor))).toEqual(["b/(door)/actions.ts", "b/(door)/layout.tsx", "b/(door)/login/page.tsx", "b/(door)/start/[token]/page.tsx"]);
    // The keeper sends a visitor with no session to the door, so the door itself must not ask it.
    expect(paths(door.filter((file) => calls(file.text, "requireBroker")))).toEqual([]);
    expect(reachedBy(door)).toEqual(["@/server/auth/request", "@/server/brokers/access", "@/server/brokers/gate", "@/server/db/client"]);
    expect(taken(door, "@/server/brokers/access")).toEqual(["acceptInvite", "readInvite", "signInBroker"]);
    expect(taken(door, "@/server/brokers/gate")).toEqual(["currentBroker", "keepBrokerSession"]);
    const sent = exported(door.find((file) => file.path === "b/(door)/actions.ts")!.text);
    expect(sent.map((action) => action.name)).toEqual(["enter", "choosePassword"]);
    // Both check what was typed before it reaches a service, and hand the session over only when one was opened.
    for (const action of sent) {
      expect(action.body, action.name).toMatch(/\.safeParse\(/);
      expect(action.body.indexOf('if (result.status === "refused") return'), action.name).toBeGreaterThan(0);
      expect(action.body.indexOf('if (result.status === "refused") return'), action.name).toBeLessThan(action.body.indexOf("await keepBrokerSession(result.session)"));
    }
  });

  it("hands an invitation's address to no other site", () => {
    const page = door.find((file) => file.path === "b/(door)/start/[token]/page.tsx")!.text;
    expect(page).toMatch(/referrer: "no-referrer"/);
    expect(readFileSync(join(process.cwd(), "next.config.ts"), "utf8")).toMatch(/source: "\/b\/start\/:token\*", headers: \[\{ key: "Referrer-Policy", value: "no-referrer" \}\]/);
    // An invitation that opens no one shows one sentence, and the form is never built for it.
    expect(page.indexOf("if (!invited)")).toBeGreaterThan(0);
    expect(page.indexOf("if (!invited)")).toBeLessThan(page.indexOf("<StartForm"));
  });

  it("has a roof and a manifest that read nothing", () => {
    const text = (path: string) => side.find((file) => file.path === path)!.text;
    expect(paths(side.filter((file) => /route\.tsx?$/.test(file.path)))).toEqual(["b/app.webmanifest/route.ts"]);
    for (const path of ["b/layout.tsx", "b/app.webmanifest/route.ts"]) expect(text(path), path).not.toMatch(/getDb|@\/server|cookies\(|params/);
    // The same manifest for everyone: it carries no address that is anyone's.
    expect(text("b/app.webmanifest/route.ts")).toMatch(/start_url: "\/b",/);
  });

  it("reaches only the services that keep a broker to their own requests and their own account", () => {
    // The portal takes the broker the keeper answered with. Nothing here lists brokers, makes an invitation, reads a client's file, or opens a paper.
    expect(reachedBy(inside)).toEqual(["@/server/auth/request", "@/server/brokers/access", "@/server/brokers/gate", "@/server/brokers/portal", "@/server/db/client", "@/server/shared/errors"]);
    // Behind the door a broker reaches what is their own of the account: its mobile, its password, and the way out.
    expect(taken(inside, "@/server/brokers/access")).toEqual(["brokerAccount", "brokerSeen", "changeBrokerPassword", "signOutBroker"]);
    expect(taken(inside, "@/server/brokers/gate")).toEqual(["brokerSessionToken", "dropBrokerSession", "requireBroker"]);
    expect(taken(side, "@/server/auth/request")).toEqual(["requestOrigin"]);
    expect(reachedBy(side).filter((module) => !/^@\/server\/(brokers\/(access|gate|portal)|auth\/request|db\/client|shared\/errors)$/.test(module))).toEqual([]);
  });

  it("shows no file's contents: nothing under it links to a kept file", () => {
    expect(paths(side.filter((file) => /\/files\/|openPaperFile|openFollowFile|fileBlobs/.test(file.text)))).toEqual([]);
  });
});

describe("the services a broker's account reaches", () => {
  const portal = readFileSync(join(process.cwd(), "src/server/brokers/portal.ts"), "utf8");
  const serverRoot = join(process.cwd(), "src/server");
  const server: Source[] = sources(serverRoot).map((path) => ({ path: path.slice(serverRoot.length + 1), text: readFileSync(path, "utf8") }));

  it("keep the two doors apart: each reads its own sessions and its own cookie, and neither the other's", () => {
    // A broker's sessions are touched by the brokers' door, and by the office's service only to end them.
    expect(paths(server.filter((file) => /\bbrokerSessions\b/.test(file.text)))).toEqual(["brokers/access.ts", "brokers/service.ts", "db/schema/brokers.ts"]);
    const service = server.find((file) => file.path === "brokers/service.ts")!.text;
    expect([...service.matchAll(/\b(\w+)\(brokerSessions\)/g)].map((match) => match[1])).toEqual(["delete", "delete"]);
    // The brokers' cookie is named in one place and read by their gate alone.
    expect(paths(server.filter((file) => /\bBROKER_COOKIE\b/.test(file.text)))).toEqual(["auth/request.ts", "brokers/gate.ts"]);
    const gate = server.find((file) => file.path === "brokers/gate.ts")!.text;
    expect(gate).not.toMatch(/\bSESSION_COOKIE\b|\bSTEP_COOKIE\b|\breadSession\(|\bcurrentSession\(|\brequireActor\(|@\/server\/auth\/session/);
    // And nothing of the office's sign-in knows a broker: no broker is let in by the office's door.
    expect(paths(server.filter((file) => file.path.startsWith("auth/") && /from "\.\.\/brokers\/|\bbrokerSessions\b|import \{[^}]*\bbrokers\b[^}]*\} from "\.\.\/db\/schema"/.test(file.text)))).toEqual([]);
  });

  it("keep a broker's password where nobody of the office reads it", () => {
    // The hash is written by the door, cleared by the office's service, and read back by the door alone.
    const readers = server.filter((file) => /\bpasswordHash\b/.test(file.text) && /\bbrokers\b/.test(file.text) && file.path.startsWith("brokers/"));
    expect(paths(readers)).toEqual(["brokers/access.ts", "brokers/service.ts"]);
    const service = server.find((file) => file.path === "brokers/service.ts")!.text;
    // The office's side never sets one: it only clears it, and says whether there is one.
    expect(service).not.toMatch(/hashPassword|verifyPassword/);
    expect([...service.matchAll(/passwordHash: ([^,}\n]+)/g)].map((match) => match[1]!.trim())).toEqual(["null"]);
  });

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
