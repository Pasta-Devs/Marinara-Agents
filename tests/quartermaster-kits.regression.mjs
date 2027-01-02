// Kits (0.5.0, issue #3159): saving a chat's inventory as a kit, the import
// preview, the merge rules, undo, and the offer for a linked persona.
import assert from "node:assert/strict";
import { test } from "node:test";
import { withQuartermaster } from "./fixtures/quartermaster-server.mjs";

const item = (id, name, location = "bag", extra = {}) => ({
  id,
  name,
  description: `${name} description`,
  quantity: 1,
  location,
  favorite: false,
  ...extra,
});
const chats = {
  a: { id: "a", personaId: "privateer", metadata: {} },
  b: { id: "b", personaId: "privateer", metadata: {} },
};
const PRIVATEER = [
  item("coat", "Signature Coat", "equipped:outerwear_torso"),
  item("boots", "Boots", "equipped:feet"),
  item("sword", "Sword", "equipped:weapon_right_hand"),
  item("rum", "Rum", "bag", { quantity: 3 }),
];
const ok = async (response) => {
  assert.equal(response.status, 200, await response.clone().text());
  return response.json();
};
const sheet = (qm, chatId) => qm.documents.get(`${chatId}:persona`)?.data;
const byName = (qm, chatId, name) => sheet(qm, chatId).items.filter((entry) => entry.name === name);
const inChat = (chatId, path) => `/inventory/:chatId/:ownerId${path}`;
const call = (qm, method, chatId, path, params = {}, body) =>
  qm.call(method, inChat(chatId, path), { chatId, ownerId: "persona", ...params }, body);

async function saveKit(qm, links = []) {
  const { kit } = await ok(await call(qm, "POST", "a", "/kits/save", {}, { name: "Privateer", links }));
  return kit;
}

test("a chat's inventory saved as a kit imports into an empty chat, once, and undoes", async () => {
  await withQuartermaster({ chats, inventory: { "a:persona": { items: PRIVATEER, outfits: [] } } }, async (qm) => {
    const kit = await saveKit(qm);
    assert.equal(kit.items.length, 4);
    assert.deepEqual(
      (await ok(await qm.call("GET", "/kits", {}))).kits.map((entry) => entry.name),
      ["Privateer"],
    );

    const preview = await ok(await call(qm, "GET", "b", "/kits/:kitId/preview", { kitId: kit.id }));
    assert.deepEqual(new Set(preview.plan.items.map((entry) => entry.status)), new Set(["new"]));

    const applied = await ok(await call(qm, "POST", "b", "/kits/:kitId/apply", { kitId: kit.id }, {}));
    assert.equal(applied.report.added, 4);
    assert.equal(byName(qm, "b", "Sword")[0].location, "equipped:weapon_right_hand");
    assert.equal(byName(qm, "b", "Rum")[0].quantity, 3);

    // Applying the same kit again changes nothing: no duplicates, no added quantities.
    const again = await ok(await call(qm, "POST", "b", "/kits/:kitId/apply", { kitId: kit.id }, {}));
    assert.deepEqual(again.report, { added: 0, changed: 0, removed: 0, unequipped: 0, outfitsAdded: 0 });
    assert.equal(sheet(qm, "b").items.length, 4);
    assert.equal(byName(qm, "b", "Rum")[0].quantity, 3);

    // Undo kit import is Restore inventory: back to before the last import.
    await ok(await call(qm, "POST", "b", "/restore"));
    assert.equal(sheet(qm, "b").items.length, 0, "an import that changed nothing keeps the first import's undo");
  });
});

test("merge keeps the chat's items, and conflicts follow the choices", async () => {
  const daggers = item("daggers", "Dagger", "bag", { quantity: 2 });
  const oldSword = item("cutlass", "Sword", "bag", { description: "A chipped blade" });
  await withQuartermaster(
    {
      chats,
      inventory: {
        "a:persona": { items: PRIVATEER, outfits: [] },
        "b:persona": { items: [daggers, oldSword], outfits: [] },
      },
    },
    async (qm) => {
      const kit = await saveKit(qm);
      const { plan } = await ok(await call(qm, "GET", "b", "/kits/:kitId/preview", { kitId: kit.id }));
      const swordEntry = plan.items.find((entry) => entry.itemId === "cutlass");
      assert.equal(swordEntry.status, "conflict");
      assert.deepEqual(swordEntry.differs, ["description", "location"]);
      assert.deepEqual(plan.chatOnly, ["daggers"]);

      // The default merge: the kit's new items come in, the daggers and the chat's sword stay as they are.
      await ok(await call(qm, "POST", "b", "/kits/:kitId/apply", { kitId: kit.id }, {}));
      assert.equal(byName(qm, "b", "Dagger")[0].quantity, 2);
      assert.equal(byName(qm, "b", "Sword")[0].description, "A chipped blade");
      assert.equal(sheet(qm, "b").items.length, 5);

      // Use the kit's sword; keep both for another try; remove the daggers.
      const choices = { items: { [swordEntry.kitItemId]: "kit" }, remove: ["daggers"] };
      await ok(await call(qm, "POST", "b", "/kits/:kitId/apply", { kitId: kit.id }, choices));
      assert.equal(byName(qm, "b", "Sword")[0].description, "Sword description");
      assert.equal(byName(qm, "b", "Sword")[0].location, "equipped:weapon_right_hand");
      assert.equal(byName(qm, "b", "Dagger").length, 0);
      await ok(await call(qm, "POST", "b", "/restore"));
      await ok(
        await call(
          qm,
          "POST",
          "b",
          "/kits/:kitId/apply",
          { kitId: kit.id },
          { items: { [swordEntry.kitItemId]: "both" } },
        ),
      );
      assert.deepEqual(
        sheet(qm, "b")
          .items.filter((entry) => entry.name.startsWith("Sword"))
          .map((entry) => entry.name)
          .sort(),
        ["Sword", "Sword (2)"],
      );

      // Replace: only the kit's items.
      await ok(await call(qm, "POST", "b", "/kits/:kitId/apply", { kitId: kit.id }, { mode: "replace" }));
      assert.deepEqual(
        sheet(qm, "b")
          .items.map((entry) => entry.name)
          .sort(),
        ["Boots", "Rum", "Signature Coat", "Sword"],
      );
    },
  );
});

test("a slot another item fills keeps what's worn unless the kit's is chosen", async () => {
  const pistol = item("pistol", "Pistol", "equipped:weapon_right_hand");
  await withQuartermaster(
    {
      chats,
      inventory: { "a:persona": { items: PRIVATEER, outfits: [] }, "b:persona": { items: [pistol], outfits: [] } },
    },
    async (qm) => {
      const kit = await saveKit(qm);
      const { plan } = await ok(await call(qm, "GET", "b", "/kits/:kitId/preview", { kitId: kit.id }));
      assert.deepEqual(
        plan.slots.map((entry) => [entry.slot, entry.itemId]),
        [["weapon_right_hand", "pistol"]],
      );
      await ok(await call(qm, "POST", "b", "/kits/:kitId/apply", { kitId: kit.id }, {}));
      assert.equal(byName(qm, "b", "Pistol")[0].location, "equipped:weapon_right_hand");
      assert.equal(byName(qm, "b", "Sword")[0].location, "bag");
      await ok(await call(qm, "POST", "b", "/restore"));
      await ok(
        await call(qm, "POST", "b", "/kits/:kitId/apply", { kitId: kit.id }, { slots: { weapon_right_hand: "kit" } }),
      );
      assert.equal(byName(qm, "b", "Pistol")[0].location, "bag");
      assert.equal(byName(qm, "b", "Sword")[0].location, "equipped:weapon_right_hand");
    },
  );
});

test("a linked kit is offered for its persona until handled, and again when the persona changes", async () => {
  await withQuartermaster({ chats, inventory: { "a:persona": { items: PRIVATEER, outfits: [] } } }, async (qm) => {
    const kit = await saveKit(qm, [{ id: "privateer", library: "persona" }]);
    const offer = await ok(await call(qm, "GET", "b", "/kits/offer"));
    assert.deepEqual(
      offer.kits.map((entry) => entry.id),
      [kit.id],
    );
    assert.equal(offer.empty, true);
    await ok(await call(qm, "POST", "b", "/kits/offer/dismiss", {}, { kitIds: [kit.id] }));
    assert.deepEqual((await ok(await call(qm, "GET", "b", "/kits/offer"))).kits, []);
    // Another persona: nothing linked. Back to the privateer: offered again.
    chats.b.personaId = "merchant";
    assert.deepEqual((await ok(await call(qm, "GET", "b", "/kits/offer"))).kits, []);
    await ok(await call(qm, "POST", "b", "/kits/offer/dismiss", {}, { kitIds: [] }));
    chats.b.personaId = "privateer";
    assert.deepEqual(
      (await ok(await call(qm, "GET", "b", "/kits/offer"))).kits.map((entry) => entry.id),
      [kit.id],
    );
    // An unlinked kit is never offered.
    await ok(await qm.call("PATCH", "/kits/:kitId", { kitId: kit.id }, { links: [] }));
    assert.deepEqual((await ok(await call(qm, "GET", "b", "/kits/offer"))).kits, []);
  });
});

test("editing and deleting a kit", async () => {
  await withQuartermaster({ chats, inventory: { "a:persona": { items: PRIVATEER, outfits: [] } } }, async (qm) => {
    const kit = await saveKit(qm);
    const items = kit.items
      .filter((entry) => entry.name !== "Rum")
      .map((entry) => (entry.name === "Boots" ? { ...entry, quantity: 2 } : entry));
    const { kit: edited } = await ok(
      await qm.call("PATCH", "/kits/:kitId", { kitId: kit.id }, { name: "Sea kit", items }),
    );
    assert.equal(edited.name, "Sea kit");
    assert.equal(edited.items.length, 3);
    assert.equal(edited.items.find((entry) => entry.name === "Boots").quantity, 2);
    // A picture can't be set from an edit, only kept.
    const forged = edited.items.map((entry) => ({ ...entry, imageFile: "x.png" }));
    const { kit: kept } = await ok(await qm.call("PATCH", "/kits/:kitId", { kitId: kit.id }, { items: forged }));
    assert.ok(kept.items.every((entry) => entry.imageFile === undefined));
    await ok(await qm.call("DELETE", "/kits/:kitId", { kitId: kit.id }));
    assert.deepEqual((await ok(await qm.call("GET", "/kits", {}))).kits, []);
  });
});

test("a kit keeps its own copy of an outfit portrait and gives each import a copy", async () => {
  const png =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
  const outfit = { id: "garb", name: "Captain's garb", description: "", slots: {}, portraitFile: null };
  await withQuartermaster(
    { chats, inventory: { "a:persona": { items: PRIVATEER, outfits: [outfit] } } },
    async (qm) => {
      await ok(await call(qm, "POST", "a", "/outfits/:outfitId/portrait", { outfitId: "garb" }, { imageDataUrl: png }));
      const kit = await saveKit(qm);
      assert.ok(kit.outfits[0].portraitFile, "the kit has its own portrait file");
      // Deleting the chat's portrait doesn't touch the kit's copy.
      await ok(await call(qm, "DELETE", "a", "/outfits/:outfitId/portrait", { outfitId: "garb" }));
      await ok(await call(qm, "POST", "b", "/kits/:kitId/apply", { kitId: kit.id }, {}));
      const imported = sheet(qm, "b").outfits[0];
      assert.ok(imported.portraitFile);
      const portrait = await call(qm, "GET", "b", "/outfits/:outfitId/portrait", { outfitId: imported.id });
      assert.equal(portrait.status, 200);
    },
  );
});

test("Add to kit keeps the kit's, replaces it, or keeps both", async () => {
  const sword = item("sword-2", "Sword", "bag", { description: "A new blade" });
  await withQuartermaster(
    {
      chats,
      inventory: { "a:persona": { items: PRIVATEER, outfits: [] }, "b:persona": { items: [sword], outfits: [] } },
    },
    async (qm) => {
      const kit = await saveKit(qm);
      const add = (choice) =>
        call(
          qm,
          "POST",
          "b",
          "/kits/save",
          {},
          { kitId: kit.id, itemIds: ["sword-2"], choices: { "sword-2": choice } },
        );
      let saved = (await ok(await add("kit"))).kit;
      assert.equal(saved.items.find((entry) => entry.name === "Sword").description, "Sword description");
      saved = (await ok(await add("both"))).kit;
      assert.deepEqual(
        saved.items
          .filter((entry) => entry.name.startsWith("Sword"))
          .map((entry) => entry.name)
          .sort(),
        ["Sword", "Sword (2)"],
      );
      saved = (await ok(await add("chat"))).kit;
      assert.equal(saved.items.find((entry) => entry.name === "Sword").description, "A new blade");
    },
  );
});

test("Undo kit import stays offered after the import, and Reset inventory empties the chat", async () => {
  const daggers = item("daggers", "Dagger", "bag", { quantity: 2 });
  await withQuartermaster(
    {
      chats,
      inventory: { "a:persona": { items: PRIVATEER, outfits: [] }, "b:persona": { items: [daggers], outfits: [] } },
    },
    async (qm) => {
      const kit = await saveKit(qm);
      assert.equal((await ok(await call(qm, "GET", "b", "/kits/undo"))).undo, null);
      await ok(await call(qm, "POST", "b", "/kits/:kitId/apply", { kitId: kit.id }, {}));
      assert.equal((await ok(await call(qm, "GET", "b", "/kits/undo"))).undo.kitName, "Privateer");
      await ok(await call(qm, "POST", "b", "/kits/undo"));
      assert.deepEqual(
        sheet(qm, "b").items.map((entry) => entry.name),
        ["Dagger"],
      );
      assert.equal((await ok(await call(qm, "GET", "b", "/kits/undo"))).undo, null);
      assert.equal((await call(qm, "POST", "b", "/kits/undo")).status, 409);

      await ok(await call(qm, "POST", "b", "/reset"));
      assert.deepEqual(sheet(qm, "b").items, []);
      await ok(await call(qm, "POST", "b", "/restore"));
      assert.deepEqual(
        sheet(qm, "b").items.map((entry) => entry.name),
        ["Dagger"],
      );
    },
  );
});

test("switching who you play in a chat with items is reported once", async () => {
  const local = { c: { id: "c", personaId: "privateer", metadata: {} } };
  await withQuartermaster(
    { chats: local, inventory: { "c:persona": { items: PRIVATEER, outfits: [] } } },
    async (qm) => {
      let offer = await ok(await call(qm, "GET", "c", "/kits/offer"));
      assert.equal(offer.playerChanged, false);
      assert.equal(offer.unrecorded, true);
      await ok(await call(qm, "POST", "c", "/kits/offer/dismiss", {}, { kitIds: [] }));
      local.c.personaId = "merchant";
      offer = await ok(await call(qm, "GET", "c", "/kits/offer"));
      assert.equal(offer.playerChanged, true);
      await ok(await call(qm, "POST", "c", "/kits/offer/dismiss", {}, { kitIds: [] }));
      assert.equal((await ok(await call(qm, "GET", "c", "/kits/offer"))).playerChanged, false);
    },
  );
});

test("a kit exported as a file imports as a new kit with its pictures", async () => {
  const png =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
  const outfit = { id: "garb", name: "Captain's garb", description: "", slots: {}, portraitFile: null };
  await withQuartermaster(
    { chats, inventory: { "a:persona": { items: PRIVATEER, outfits: [outfit] } } },
    async (qm) => {
      await ok(await call(qm, "POST", "a", "/outfits/:outfitId/portrait", { outfitId: "garb" }, { imageDataUrl: png }));
      const kit = await saveKit(qm, [{ id: "privateer", library: "persona" }]);
      const file = await ok(await qm.call("GET", "/kits/:kitId/export", { kitId: kit.id }));
      assert.equal(file.items.length, 4);
      assert.match(file.outfits[0].portrait, /^data:image\/png;base64,/u);
      const { kit: copy } = await ok(await qm.call("POST", "/kits/import", {}, file));
      assert.notEqual(copy.id, kit.id);
      assert.deepEqual(copy.links, []);
      assert.ok(copy.outfits[0].portraitFile);
      assert.equal((await qm.call("POST", "/kits/import", {}, { items: [] })).status, 400);
    },
  );
});

test("import takes only what's picked, unequips and deletes on request, and equips the kit's outfit", async () => {
  const pistol = item("pistol", "Pistol", "equipped:weapon_left_hand");
  const hat = item("hat", "Hat", "equipped:head");
  const old = { id: "old", name: "Old rags", description: "", slots: {}, portraitFile: null };
  const garb = {
    id: "garb",
    name: "Captain's garb",
    description: "",
    portraitFile: null,
    slots: { outerwear_torso: { itemId: "coat", name: "Signature Coat" }, feet: { itemId: "boots", name: "Boots" } },
  };
  await withQuartermaster(
    {
      chats,
      inventory: {
        "a:persona": { items: PRIVATEER, outfits: [garb], wornOutfitId: "garb" },
        "b:persona": { items: [pistol, hat], outfits: [old] },
      },
    },
    async (qm) => {
      const kit = await saveKit(qm);
      const garbInKit = kit.outfits.find((outfit) => outfit.name === "Captain's garb");
      assert.equal(garbInKit.equip, true, "the outfit worn when it was saved goes on");
      const rum = kit.items.find((entry) => entry.name === "Rum");
      const only = {
        items: kit.items.filter((entry) => entry !== rum).map((entry) => entry.id),
        outfits: [garbInKit.id],
      };
      const body = { only, unequip: ["hat"], removeOutfits: ["old"] };
      const { report } = await ok(await call(qm, "POST", "b", "/kits/:kitId/apply", { kitId: kit.id }, body));
      assert.equal(byName(qm, "b", "Rum").length, 0, "an unticked item isn't imported");
      assert.equal(report.unequipped, 1);
      assert.deepEqual(
        sheet(qm, "b").outfits.map((outfit) => outfit.name),
        ["Captain's garb"],
      );
      // Equipping the outfit puts its pieces on, as Equip does.
      assert.equal(byName(qm, "b", "Signature Coat")[0].location, "equipped:outerwear_torso");
      assert.equal(byName(qm, "b", "Boots")[0].location, "equipped:feet");
      assert.equal(byName(qm, "b", "Hat")[0].location, "bag");

      const { undo } = await ok(await call(qm, "GET", "b", "/kits/undo"));
      assert.deepEqual(undo.items.map((entry) => entry.name).sort(), ["Hat", "Pistol"]);
      assert.deepEqual(
        undo.outfits.map((entry) => entry.name),
        ["Old rags"],
      );
    },
  );
});

test("a linked kit isn't offered in an ongoing chat, only an empty one or after a switch", async () => {
  const local = {
    a: { id: "a", personaId: "privateer", metadata: {} },
    c: { id: "c", personaId: "privateer", metadata: {} },
  };
  await withQuartermaster(
    {
      chats: local,
      inventory: {
        "a:persona": { items: PRIVATEER, outfits: [] },
        "c:persona": { items: [item("x", "Map")], outfits: [] },
      },
    },
    async (qm) => {
      const kit = await saveKit(qm, [{ id: "privateer", library: "persona" }]);
      assert.deepEqual(
        (await ok(await call(qm, "GET", "c", "/kits/offer"))).kits,
        [],
        "a chat with items, never switched",
      );
      await ok(await call(qm, "POST", "c", "/kits/offer/dismiss", {}, { kitIds: [] }));
      local.c.personaId = "merchant";
      await ok(await call(qm, "POST", "c", "/kits/offer/dismiss", {}, { kitIds: [] }));
      local.c.personaId = "privateer";
      const after = await ok(await call(qm, "GET", "c", "/kits/offer"));
      assert.equal(after.playerChanged, true);
      assert.deepEqual(
        after.kits.map((entry) => entry.id),
        [kit.id],
        "offered after switching back",
      );
    },
  );
});

test("long names, slot choices, the outfit that goes on, one equipped outfit", async () => {
  const long = "L".repeat(200);
  const hat = item("hat", "Hat", "equipped:head");
  const capKit = item("cap", "Cap", "equipped:head", { description: "kit cap" });
  const capChat = item("cap-b", "Cap", "bag");
  const boots = item("boots-a", "Boots", "equipped:feet");
  const helmet = item("helmet-b", "Old Helmet", "bag");
  const garbKit = {
    id: "garb-a",
    name: "Garb",
    description: "",
    portraitFile: null,
    slots: { feet: { itemId: "boots-a", name: "Boots" } },
  };
  const garbChat = {
    id: "garb-b",
    name: "Garb",
    description: "",
    portraitFile: null,
    slots: { head: { itemId: "helmet-b", name: "Old Helmet" } },
  };
  await withQuartermaster(
    {
      chats,
      inventory: {
        "a:persona": { items: [item("l", long), capKit, boots], outfits: [garbKit], wornOutfitId: "garb-a" },
        "b:persona": {
          items: [item("l2", long, "bag", { description: "other" }), hat, capChat, helmet],
          outfits: [garbChat],
        },
      },
    },
    async (qm) => {
      const kit = await saveKit(qm);
      const longKit = kit.items.find((entry) => entry.name === long);
      const capInKit = kit.items.find((entry) => entry.name === "Cap");
      const body = { items: { [longKit.id]: "both" }, slots: { head: "kit" }, outfits: {} };
      // "Keep both" on a 200-character name ends (it used to hang the server).
      const { report } = await ok(await call(qm, "POST", "b", "/kits/:kitId/apply", { kitId: kit.id }, body));
      assert.equal(sheet(qm, "b").items.filter((entry) => entry.name.startsWith("LLLL")).length, 2);
      // The kit's outfit conflicts with this chat's and stays this chat's, so it isn't put on and
      // makes no items it doesn't list.
      assert.equal(byName(qm, "b", "Old Helmet")[0].location, "bag");
      // "Wear the kit's" puts the chat's Cap on, even with the Cap's own conflict kept as this chat's.
      assert.equal(byName(qm, "b", "Cap")[0].location, "equipped:head");
      assert.equal(byName(qm, "b", "Hat")[0].location, "bag");
      void report;
      void capInKit;
      // Saving a second worn outfit leaves one outfit set to equip.
      await ok(await call(qm, "POST", "a", "/outfits", {}, { name: "Second" }));
      const second = sheet(qm, "a").outfits.find((outfit) => outfit.name === "Second");
      await ok(await call(qm, "POST", "a", "/outfits/:outfitId/equip", { outfitId: second.id }));
      const saved = (await ok(await call(qm, "POST", "a", "/kits/save", {}, { kitId: kit.id, outfitIds: [second.id] })))
        .kit;
      assert.deepEqual(
        saved.outfits.filter((outfit) => outfit.equip).map((outfit) => outfit.name),
        ["Second"],
      );
    },
  );
});

test("an equipped outfit's unticked pieces come and are counted; hidden slots go to the Bag", async () => {
  const briefs = item("briefs", "Briefs", "equipped:underwear_bottom");
  const boots = item("boots-a", "Boots", "equipped:feet");
  const garb = {
    id: "garb",
    name: "Garb",
    description: "",
    portraitFile: null,
    slots: { feet: { itemId: "boots-a", name: "Boots" } },
  };
  await withQuartermaster(
    {
      chats,
      inventory: {
        "a:persona": { items: [boots, briefs], outfits: [garb], wornOutfitId: "garb", showUnderwear: true },
      },
    },
    async (qm) => {
      const kit = await saveKit(qm);
      const { kit: shown } = await ok(await call(qm, "GET", "b", "/kits/:kitId/preview", { kitId: kit.id }));
      assert.equal(shown.items.find((entry) => entry.name === "Briefs").location, "bag", "underwear is off in chat b");
      const only = { items: [], outfits: [kit.outfits[0].id] };
      const { report } = await ok(await call(qm, "POST", "b", "/kits/:kitId/apply", { kitId: kit.id }, { only }));
      assert.equal(report.added, 1);
      assert.equal(byName(qm, "b", "Boots")[0].location, "equipped:feet");
    },
  );
});

test("reset keeps its own undo past a tracker turn; a JSON import clears the kit undo", async () => {
  const { trackerTurn } = await import("./fixtures/quartermaster-server.mjs");
  const local = { c: { id: "c", personaId: "aria", metadata: {} } };
  await withQuartermaster(
    { chats: local, inventory: { "c:persona": { items: [item("rope", "Rope")], outfits: [] } } },
    async (qm) => {
      await ok(await call(qm, "POST", "c", "/reset"));
      await trackerTurn(
        qm,
        { changes: [], newItems: [], noLongerHas: [], equipOutfit: null, unsure: [] },
        "She waits.",
      );
      const { undo } = await ok(await call(qm, "GET", "c", "/kits/undo"));
      assert.equal(undo.kind, "reset");
      await ok(await call(qm, "POST", "c", "/kits/undo"));
      assert.deepEqual(
        sheet(qm, "c").items.map((entry) => entry.name),
        ["Rope"],
      );
      // Reset of an empty chat changes nothing, and keeps what Restore had.
      await ok(await call(qm, "POST", "c", "/reset"));
      await ok(await call(qm, "POST", "c", "/reset"));
      assert.equal((await ok(await call(qm, "GET", "c", "/kits/undo"))).undo.kind, "reset");
      await ok(await call(qm, "POST", "c", "/import", {}, { items: [item("map", "Map")], outfits: [] }));
      assert.equal((await ok(await call(qm, "GET", "c", "/kits/undo"))).undo, null);
    },
  );
});

test("the dry run is what the import does, and re-importing an equipping kit keeps the undo", async () => {
  const coat = item("coat", "Coat", "equipped:outerwear_torso");
  const garb = {
    id: "garb",
    name: "Garb",
    description: "",
    portraitFile: null,
    slots: { outerwear_torso: { itemId: "coat", name: "Coat" } },
  };
  await withQuartermaster(
    {
      chats,
      inventory: {
        "a:persona": { items: [coat], outfits: [garb], wornOutfitId: "garb" },
        "b:persona": { items: [item("hat", "Hat", "equipped:head")], outfits: [] },
      },
    },
    async (qm) => {
      const kit = await saveKit(qm);
      const { diff } = await ok(await call(qm, "POST", "b", "/kits/:kitId/apply", { kitId: kit.id }, { dryRun: true }));
      assert.deepEqual(
        sheet(qm, "b").items.map((entry) => entry.name),
        ["Hat"],
        "a dry run saves nothing",
      );
      assert.deepEqual(diff.added.map(([name]) => name).sort(), ["Coat", "Outfit: Garb"]);
      assert.deepEqual(
        diff.unequipped.map(([name]) => name),
        ["Hat"],
      );
      assert.equal(diff.outfitOn, "Garb");
      await ok(await call(qm, "POST", "b", "/kits/:kitId/apply", { kitId: kit.id }, {}));
      assert.equal(byName(qm, "b", "Hat")[0].location, "bag");
      // The same import again changes nothing and keeps the first import's undo.
      await ok(await call(qm, "POST", "b", "/kits/:kitId/apply", { kitId: kit.id }, {}));
      await ok(await call(qm, "POST", "b", "/kits/undo"));
      assert.deepEqual(
        sheet(qm, "b").items.map((entry) => `${entry.name}@${entry.location}`),
        ["Hat@equipped:head"],
      );
    },
  );
});

test("kit edits, saves and files", async () => {
  const garb = {
    id: "garb",
    name: "Look",
    description: "",
    portraitFile: null,
    slots: { outerwear_torso: { itemId: "coat", name: "Coat" } },
  };
  const potions = [
    item("p1", "Potion", "bag", { description: "healing" }),
    item("p2", "Potion", "bag", { description: "poison" }),
  ];
  await withQuartermaster(
    {
      chats,
      inventory: {
        "a:persona": {
          items: [item("coat", "Coat", "equipped:outerwear_torso"), ...potions],
          outfits: [garb],
          wornOutfitId: "garb",
        },
      },
    },
    async (qm) => {
      const kit = await saveKit(qm);
      assert.deepEqual(
        kit.items.map((entry) => entry.name).sort(),
        ["Coat", "Potion", "Potion (2)"],
        "two same-named items both kept",
      );
      // Renaming an item in Edit renames it in the kit's outfit.
      const edited = structuredClone(kit);
      edited.items.find((entry) => entry.name === "Coat").name = "Red Coat";
      const { kit: renamed } = await ok(await qm.call("PATCH", "/kits/:kitId", { kitId: kit.id }, edited));
      assert.equal(renamed.outfits[0].slots.outerwear_torso.name, "Red Coat");
      // A crafted kit file can't put objects or huge names into a chat.
      const file = {
        quartermasterKit: 1,
        name: "x",
        items: [],
        outfits: [{ name: "o", slots: { feet: { name: "A".repeat(5000), description: { a: 1 } } } }],
      };
      const { kit: crafted } = await ok(await qm.call("POST", "/kits/import", {}, file));
      assert.equal(crafted.outfits[0].slots.feet.name.length, 200);
      assert.equal(crafted.outfits[0].slots.feet.description, "");
    },
  );
});

test("Restore keeps the kit undo; Replace drops pending changes for deleted items", async () => {
  const pending = [{ id: "pend", itemId: "locket", kind: "update", before: {}, after: {} }];
  const local = { c: { id: "c", personaId: "aria", metadata: {} }, a: { id: "a", personaId: "aria", metadata: {} } };
  await withQuartermaster(
    {
      chats: local,
      inventory: {
        "a:persona": { items: [item("rope", "Rope")], outfits: [] },
        "c:persona": {
          items: [item("locket", "Locket", "bag", { hidden: true })],
          outfits: [],
          pendingHiddenChanges: pending,
        },
      },
    },
    async (qm) => {
      const kit = await saveKit(qm);
      await ok(await call(qm, "POST", "c", "/kits/:kitId/apply", { kitId: kit.id }, { mode: "replace" }));
      assert.deepEqual(sheet(qm, "c").pendingHiddenChanges, []);
      await ok(await call(qm, "POST", "c", "/restore"));
      // Restore undoes one step; the kit undo stays, with its own list.
      assert.equal((await ok(await call(qm, "GET", "c", "/kits/undo"))).undo.kind, "import");
    },
  );
});

test("worn-outfit switch records an undo; two same-named worn items; Keep both names; slot-only outfit change", async () => {
  const daggers = [
    item("d1", "Dagger", "equipped:weapon_right_hand"),
    item("d2", "Dagger", "equipped:weapon_left_hand", { description: "other" }),
  ];
  const pair = {
    id: "pair",
    name: "Pair",
    description: "",
    portraitFile: null,
    slots: { weapon_right_hand: { itemId: "d1", name: "Dagger" }, weapon_left_hand: { itemId: "d2", name: "Dagger" } },
  };
  await withQuartermaster({ chats, inventory: { "a:persona": { items: daggers, outfits: [pair] } } }, async (qm) => {
    const kit = await saveKit(qm);
    const slots = kit.outfits[0].slots;
    assert.deepEqual([slots.weapon_right_hand.name, slots.weapon_left_hand.name].sort(), ["Dagger", "Dagger (2)"]);
    await ok(await call(qm, "POST", "b", "/kits/:kitId/apply", { kitId: kit.id }, {}));
    // Equipping the kit's outfit puts both daggers on.
    await ok(await call(qm, "POST", "b", "/outfits/:outfitId/equip", { outfitId: sheet(qm, "b").outfits[0].id }));
    assert.deepEqual(
      sheet(qm, "b")
        .items.map((entry) => entry.location)
        .sort(),
      ["equipped:weapon_left_hand", "equipped:weapon_right_hand"],
    );
  });

  const alpha = {
    id: "alpha",
    name: "Alpha",
    description: "",
    portraitFile: null,
    slots: { feet: { itemId: "b1", name: "Boots" } },
    chosen: 2,
  };
  const beta = {
    id: "beta",
    name: "Beta",
    description: "",
    portraitFile: null,
    slots: { feet: { itemId: "b1", name: "Boots" } },
  };
  const boots = item("b1", "Boots", "equipped:feet");
  await withQuartermaster(
    {
      chats,
      inventory: {
        "a:persona": { items: [boots], outfits: [beta] },
        "b:persona": { items: [boots], outfits: [alpha, beta] },
      },
    },
    async (qm) => {
      const kit = await saveKit(qm);
      await ok(
        await qm.call(
          "PATCH",
          "/kits/:kitId",
          { kitId: kit.id },
          { outfits: kit.outfits.map((outfit) => ({ ...outfit, equip: true })) },
        ),
      );
      await ok(await call(qm, "POST", "b", "/kits/:kitId/apply", { kitId: kit.id }, {}));
      assert.equal(
        (await ok(await call(qm, "GET", "b", "/kits/undo"))).undo?.kitName,
        "Privateer",
        "switching the worn outfit is a change",
      );
    },
  );

  await withQuartermaster(
    {
      chats,
      inventory: {
        "a:persona": {
          items: [
            item("r1", "Rope", "bag", { description: "silk" }),
            item("r2", "Rope", "bag", { description: "hemp" }),
          ],
          outfits: [],
        },
        "b:persona": { items: [item("r3", "Rope")], outfits: [] },
      },
    },
    async (qm) => {
      const kit = await saveKit(qm);
      const items = Object.fromEntries(kit.items.map((entry) => [entry.id, "both"]));
      await ok(await call(qm, "POST", "b", "/kits/:kitId/apply", { kitId: kit.id }, { items }));
      const names = sheet(qm, "b").items.map((entry) => entry.name);
      assert.equal(new Set(names).size, names.length, `no two items share a name: ${names}`);
    },
  );

  const look = (slot) => ({
    id: `look-${slot}`,
    name: "Look",
    description: "",
    portraitFile: null,
    slots: { [slot]: { itemId: "ring", name: "Ring" } },
  });
  await withQuartermaster(
    {
      chats,
      inventory: {
        "a:persona": { items: [item("ring", "Ring")], outfits: [look("extra_wearable_1")] },
        "b:persona": { items: [item("ring", "Ring")], outfits: [look("extra_wearable_2")] },
      },
    },
    async (qm) => {
      const kit = await saveKit(qm);
      const outfits = { [kit.outfits[0].id]: "kit" };
      const { diff } = await ok(
        await call(qm, "POST", "b", "/kits/:kitId/apply", { kitId: kit.id }, { outfits, dryRun: true }),
      );
      assert.equal(diff.changed.length, 1, "a slot-only outfit change shows");
    },
  );
});

test("undo, import and kit edits refuse a stale list", async () => {
  await withQuartermaster({ chats, inventory: { "a:persona": { items: PRIVATEER, outfits: [] } } }, async (qm) => {
    const kit = await saveKit(qm);
    const { revision } = await ok(
      await call(qm, "POST", "b", "/kits/:kitId/apply", { kitId: kit.id }, { dryRun: true }),
    );
    await ok(await call(qm, "POST", "b", "/items", {}, { name: "Late" }));
    assert.equal((await call(qm, "POST", "b", "/kits/:kitId/apply", { kitId: kit.id }, { revision })).status, 409);
    await ok(await call(qm, "POST", "b", "/kits/:kitId/apply", { kitId: kit.id }, {}));
    const { undo } = await ok(await call(qm, "GET", "b", "/kits/undo"));
    await ok(await call(qm, "POST", "b", "/items", {}, { name: "Later" }));
    assert.equal((await call(qm, "POST", "b", "/kits/undo", {}, { revision: undo.revision })).status, 409);
    assert.equal(
      (await qm.call("PATCH", "/kits/:kitId", { kitId: kit.id }, { name: "Old draft", revision: kit.revision - 1 }))
        .status,
      409,
    );
  });
});

test("re-saving same-named items pairs them with the kit's numbered copies", async () => {
  const daggers = [
    item("d1", "Dagger", "equipped:weapon_right_hand"),
    item("d2", "Dagger", "equipped:weapon_left_hand", { description: "other" }),
  ];
  await withQuartermaster({ chats, inventory: { "a:persona": { items: daggers, outfits: [] } } }, async (qm) => {
    const kit = await saveKit(qm);
    const again = (await ok(await call(qm, "POST", "a", "/kits/save", {}, { kitId: kit.id, itemIds: ["d1", "d2"] })))
      .kit;
    assert.deepEqual(again.items.map((entry) => `${entry.name}@${entry.location}`).sort(), [
      "Dagger (2)@equipped:weapon_left_hand",
      "Dagger@equipped:weapon_right_hand",
    ]);
  });
});

test("an equip that only refreshes snapshot details keeps the undo; undo clears recent updates; a changed kit is refused", async () => {
  const { trackerTurn } = await import("./fixtures/quartermaster-server.mjs");
  const coat = item("coat", "Coat", "equipped:outerwear_torso");
  const travel = {
    id: "travel",
    name: "Travel",
    description: "",
    portraitFile: null,
    slots: { outerwear_torso: { itemId: "coat", name: "Coat", description: "old text" } },
  };
  const local = { a: chats.a, c: { id: "c", personaId: "aria", metadata: {} } };
  await withQuartermaster(
    {
      chats: local,
      inventory: {
        "a:persona": { items: [coat], outfits: [travel], wornOutfitId: "travel" },
        "c:persona": { items: [], outfits: [] },
      },
    },
    async (qm) => {
      const kit = await saveKit(qm);
      await ok(await call(qm, "POST", "c", "/kits/:kitId/apply", { kitId: kit.id }, {}));
      const first = (await ok(await call(qm, "GET", "c", "/kits/undo"))).undo.at;
      // A description edit leaves the outfit's snapshot behind; the re-import only refreshes it.
      const coatInC = sheet(qm, "c").items[0];
      await ok(await call(qm, "PATCH", "c", "/items/:itemId", { itemId: coatInC.id }, { description: "new text" }));
      await ok(
        await call(
          qm,
          "POST",
          "c",
          "/kits/:kitId/apply",
          { kitId: kit.id },
          { items: { [kit.items[0].id]: "current" } },
        ),
      );
      assert.equal((await ok(await call(qm, "GET", "c", "/kits/undo"))).undo.at, first);

      await trackerTurn(
        qm,
        {
          changes: [],
          newItems: [{ name: "Pear", quantity: 1, location: "bag", quote: "a pear" }],
          noLongerHas: [],
          equipOutfit: null,
          unsure: [],
        },
        "She finds a pear.",
      );
      await ok(await call(qm, "POST", "c", "/kits/undo"));
      assert.equal(sheet(qm, "c").lastTrackerChange, null);

      const { kitRevision } = await ok(
        await call(qm, "POST", "c", "/kits/:kitId/apply", { kitId: kit.id }, { dryRun: true }),
      );
      await ok(await qm.call("PATCH", "/kits/:kitId", { kitId: kit.id }, { name: "Edited" }));
      assert.equal((await call(qm, "POST", "c", "/kits/:kitId/apply", { kitId: kit.id }, { kitRevision })).status, 409);
    },
  );
});

test("Reset clears Recent item updates in an empty chat too, and refuses a list that went stale", async () => {
  const local = { c: { id: "c", personaId: "aria", metadata: {} } };
  const recent = {
    appliedAt: "x",
    reasoning: "",
    addedItems: [],
    removedItems: [{ id: "rope", name: "Rope" }],
    updatedItems: [],
  };
  await withQuartermaster(
    { chats: local, inventory: { "c:persona": { items: [], outfits: [], lastTrackerChange: recent } } },
    async (qm) => {
      await ok(await call(qm, "POST", "c", "/reset", {}, {}));
      assert.equal(sheet(qm, "c").lastTrackerChange, null);
    },
  );
  await withQuartermaster(
    { chats: local, inventory: { "c:persona": { items: [item("rope", "Rope")], outfits: [] } } },
    async (qm) => {
      // The confirm listed only Rope; an item added since means the list is stale.
      await ok(await call(qm, "POST", "c", "/items", {}, { name: "Late" }));
      assert.equal((await call(qm, "POST", "c", "/reset", {}, { itemIds: ["rope"] })).status, 409);
      assert.equal(sheet(qm, "c").items.length, 2);
      const ids = sheet(qm, "c").items.map((entry) => entry.id);
      await ok(await call(qm, "POST", "c", "/reset", {}, { itemIds: ids }));
      assert.equal(sheet(qm, "c").items.length, 0);
    },
  );
});

test("a failed kit offer in one chat doesn't hold back the next chat's offer", async () => {
  const { readFile } = await import("node:fs/promises");
  const vm = await import("node:vm");
  const read = (file) => readFile(new URL(`../packages/quartermaster/src/${file}`, import.meta.url), "utf8");
  const calls = [];
  const QM = { dock: { isOpenFlag: true } };
  const window = { localStorage: { getItem: () => null, setItem() {} }, addEventListener() {} };
  const context = vm.createContext({
    QM,
    window,
    structuredClone,
    Date,
    setTimeout,
    clearTimeout,
    qmRequest: async () => ({}),
  });
  // The real chat state (setChat) and the real Kits code.
  vm.runInContext(await read("05-state.js"), context);
  vm.runInContext(await read("17-kits.js"), context);
  QM.state.ensureLoaded = () => {};
  QM.kits.offer = async (chatId) => {
    calls.push(chatId);
    throw new Error("offline");
  };
  QM.state.setChat("a");
  await QM.dock._maybeOfferKits();
  await QM.dock._maybeOfferKits();
  assert.deepEqual(calls, ["a"], "chat a waits before asking again");
  QM.state.setChat("b");
  await QM.dock._maybeOfferKits();
  assert.deepEqual(calls, ["a", "b"], "chat b's offer is asked for straight away");
});

// The real chat state and Kits code on a small fake page, for the reset buttons
// and the offer's late answers.
async function kitsDock() {
  const { readFile } = await import("node:fs/promises");
  const vm = await import("node:vm");
  const read = (file) => readFile(new URL(`../packages/quartermaster/src/${file}`, import.meta.url), "utf8");
  const node = (text = "") => {
    const n = {
      textContent: text,
      style: {},
      children: [],
      listeners: {},
      append: (...c) => n.children.push(...c),
      appendChild: (c) => n.children.push(c),
      replaceChildren: (...c) => (n.children = c),
      addEventListener: (type, fn) => (n.listeners[type] = fn),
      setAttribute() {},
      remove() {},
    };
    return n;
  };
  const confirms = [];
  const dialogs = [];
  const QM = { dock: { isOpenFlag: true, _openDialog: (options) => (dialogs.push(options), node()) } };
  QM.button = (text) => node(text);
  const window = { localStorage: { getItem: () => null, setItem() {} }, addEventListener() {} };
  const context = vm.createContext({
    QM,
    window,
    document: { createElement: () => node(), addEventListener() {}, removeEventListener() {} },
    structuredClone,
    Date,
    setTimeout,
    clearTimeout,
    qmRequest: async () => ({}),
    qmShowToast() {},
    hostConfirm: () => new Promise((resolve) => confirms.push(resolve)),
    QM_SLOT_LABELS: {},
    QM_COLOR_DANGER: "red",
    QM_COLOR_DANGER_FG: "white",
    QM_COLOR_SUCCESS: "green",
    QM_COLOR_WARNING: "yellow",
    QM_OWNER_ID: "persona",
  });
  vm.runInContext(await read("05-state.js"), context);
  vm.runInContext(await read("17-kits.js"), context);
  QM.state.ensureLoaded = () => {};
  const find = (root, text) => {
    if (root?.textContent === text) return root;
    for (const child of root?.children ?? []) {
      const hit = find(child, text);
      if (hit) return hit;
    }
    return null;
  };
  const resets = [];
  QM.kits.reset = async (chatId, itemIds) => (resets.push({ chatId, itemIds }), { items: [], outfits: [] });
  const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
  return { QM, confirms, dialogs, find, resets, tick };
}

test("Settings' Reset inventory doesn't reset a chat switched to while it asks", async () => {
  const { QM, confirms, find, resets, tick } = await kitsDock();
  QM.state.setChat("a");
  QM.state.items = [];
  QM.state.outfits = [];
  const row = QM.dock._buildResetInventoryRow();
  const pressed = find(row, "Reset inventory").listeners.click();
  QM.state.setChat("b");
  QM.state.items = [];
  QM.state.outfits = [{ id: "outfit-b" }];
  confirms[0](true);
  await pressed;
  await tick();
  assert.deepEqual(resets, [], "chat b is left alone");
});

test("the switch notice's Reset inventory sends only the items it asked about", async () => {
  const { QM, confirms, dialogs, find, resets, tick } = await kitsDock();
  QM.state.setChat("a");
  QM.state.items = [{ id: "item-1" }];
  QM.state.outfits = [];
  QM.kits.offer = async () => ({ kits: [], playerChanged: true, playerKey: "persona:p2" });
  QM.kits.list = async () => ({ kits: [] });
  await QM.dock._maybeOfferKits();
  const body = { children: dialogs.at(-1).children };
  const pressed = find(body, "Reset inventory").listeners.click();
  QM.state.items = [{ id: "item-1" }, { id: "item-late" }];
  confirms[0](true);
  await pressed;
  await tick();
  assert.deepEqual(
    resets,
    [{ chatId: "a", itemIds: ["item-1"] }],
    "the late item isn't in the list, so the server refuses it",
  );
});

test("an offer still out from an earlier visit to the chat changes nothing when it fails", async () => {
  const { QM } = await kitsDock();
  const pending = [];
  QM.kits.offer = () => new Promise((resolve, reject) => pending.push({ resolve, reject }));
  QM.state.setChat("a");
  const first = QM.dock._maybeOfferKits();
  QM.state.setChat(null);
  QM.state.setChat("a");
  const second = QM.dock._maybeOfferKits();
  pending[1].resolve({ kits: [], playerChanged: false });
  await second;
  pending[0].reject(new Error("offline"));
  await first;
  assert.equal(QM.dock._kitOfferChecked, "a", "the newer check still counts");
  assert.equal(QM.dock._kitOfferFailed ?? null, null, "no pause from the old request");
});

test("the switch notice's Reset inventory doesn't reset a chat switched to while it asks", async () => {
  const { QM, confirms, dialogs, find, resets, tick } = await kitsDock();
  QM.state.setChat("a");
  QM.state.items = [{ id: "item-a" }];
  QM.state.outfits = [];
  QM.kits.offer = async () => ({ kits: [], playerChanged: true, playerKey: "persona:p2" });
  QM.kits.list = async () => ({ kits: [] });
  await QM.dock._maybeOfferKits();
  const pressed = find({ children: dialogs.at(-1).children }, "Reset inventory").listeners.click();
  QM.state.setChat("b");
  QM.state.items = [{ id: "item-b" }];
  QM.state.outfits = [{ id: "outfit-b" }];
  confirms[0](true);
  await pressed;
  await tick();
  assert.deepEqual(resets, [], "neither chat is reset");
  assert.deepEqual(
    QM.state.items.map((item) => item.id),
    ["item-b"],
    "chat b keeps what it shows",
  );
});
