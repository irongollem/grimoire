---
title: "Atlas: Locations"
section: World Building
section_order: 2
order: 0
summary: Chart your world as a tree of places, from a whole plane down to a single room, with maps, pins and per-player visibility at every level.
keywords: atlas, locations, places, map, hierarchy, world, region, city, town, dungeon, pin, tree, stand-in, measure, distance, travel time, route, road, roads, journey, set out, travel, party position, rations, explored, cleared, looted, loot, reveal, populate
---

The Atlas is Grimoire's location system: every place in your world, nested as deep as you like, each with its own description, art, map and player-visibility rules. Find it under **World → Atlas** in the sidebar (`/locations`). A location that can hold rooms and a floor plan (a building, dungeon, store, tavern, inn or wilds) is called a **site**; running one at the table has its own page, [Sites: Maps, Rooms & Running a Dungeon](#sites-maps-rooms-running-a-dungeon).

## Key ideas

| Term | Meaning |
| --- | --- |
| Hierarchy | Every location has one parent and any number of children. A location's `Type` also gives it a **tier** (cosmic, land, settlement, district, site, or interior) which decides what kind of map it gets and how its children sit on it. |
| The table | The map that fills the Atlas, with a card of places on one side and the card of one place on the other. |
| Site | A building, dungeon, store, tavern, inn or wilds: the six types with a floor plan of their own (rooms, doors, traced regions). Everything else places its children with pins instead. |
| Vague container | World, Plane, Continent, Region or Country: too broad to be a single map pin, so the Atlas pins straight through them to the nearest concrete place inside. |
| Interior space | A Room or Grounds: bound to its site's floor plan rather than pinned on a map of its own. |

## Places and Notice boards

The Atlas page has two tabs: **Places | Notice boards** (`/locations?tab=notice-boards`). Places is the tree described below; **Notice boards** lists the boards you have pinned for your players. See [Atlas: Notice Boards](#atlas-notice-boards). A place's own page has a **Notice boards here** line with **+ New notice board here**, which makes a board already hung at that place.

## The map, the places and the details

The Atlas is one map edge to edge. On it float two cards: **Places** on the left and the details of one place on the right. Fold either with its arrow and it becomes a small slip you can open again; the map centres in whatever space is left. On a narrow screen only one card may be open at a time, and on a phone or a tablet held upright the map sits on top with the cards under it. Opening Look up, the Familiar or Chat folds the details.

**The map you see.** A place with its own map shows it. A place without one shows the nearest map above it, with its own pin lit, and says so above the toolbar. If it has no pin there yet, it asks you to click where it stands (or **Skip**). Skip, and the cross on that note, close it for that place only; **No own map** on the toolbar brings it back. With no map anywhere above, a stand-in world is shown with the ways to get one: **Upload** or **Bring a map**, **Roll a map** (Beta, for towns and lands), and on a site **Draw** and **Blank grid**. You can also drop a picture on the map, or paste one. Nothing is stored on the stand-in until you add a map.

**Getting around.**

- Pick a place in the list and the map travels there.
- Tap a pin to read that place in the details card without leaving the map. Its actions take you there.
- The slip at the top names where you are; its arrow button goes up one level. When both ends have a map, going up or down plays a zoom.
- The address bar remembers the place, so the Back button walks the places you visited.

## On a phone

On a phone (and a tablet held upright) the map fills the screen and the details are a sheet at the bottom. Drag its handle, or tap it, between three heights: just the handle, half open, and raised; the map aims at the part left clear. **Places** opens the list as a full screen, one level at a time: tap a row's arrow to go inside, the Up button to come back out, a name to go there. The map's tools (Measure, Line up the grid, Place pins, Map image) are behind the **...** button. While you place pins the sheet drops out of the way, the whole map is fitted on screen, and you can drag the ghost pins with a finger. Travel starts with the journey on a phone. **Details** opens a full-screen editor; **Done** brings the map back. A tablet held sideways keeps the two floating cards, one at a time.

## The places card

- Click a row to go to it; click its expander arrow to open or close its children without going anywhere. **Collapse all** closes every branch.
- Search and the type filter flatten the tree to a list of matches. **Clear** resets them.
- Matches are listed best first: a name that is exactly what you typed, then names that start with it, then names with a later word that starts with it, then names that contain it, then tag matches, and last the places that only mention it in their description or notes (those rows say "mentioned in its text"). Press **Enter** in the search box to open the first match.
- A branch that is the only one at its level opens along with the branch above it, so you don't click through levels that hold one thing. If you have no branch open in a campaign and its top level has a single branch, it opens on arrival. You can close any of them again.
- Above the tree are the places you opened recently. Coming back to the Atlas reopens the last one in that campaign.
- Drag the card's edge to make it wider or narrower.

## The details card

The card shows the place's ancestors, its picture, name, type and tags, how many quests are staged there, and on a site what is still missing from its floor plan. Below that are four tabs:

- **Read**: description, player summary, progress and your notes.
- **Here**: the places inside it, rooms, the store, people, encounters, prepared material and loot.
- **Travel**: ways out, roads and related places.
- **Lore**: clues, habitat, connections and mentions.

Long sections open one at a time, show the first five with **Show all**, and can be filtered. Empty sections are gathered into one line that offers to add something.

Beside the name, each button does one job:

| Button | What it is for |
| --- | --- |
| **Reveal** (the eye) | Who among the players sees this place, and which parts of it (see Sharing a location with players, below). |
| **Present** | Puts this place in front of the players who already have it, as a card on their screens, until you press **Stop** (a card stays on a phone until its player closes it). Greyed out until a player has the place. |
| **Ambience** | Plays or stops the place's ambient theme on your device. |
| **Details** | What the place is: name, type, parent, tags, era, ambience, description, player summary. The card widens to write in; it saves as you type, and **Done** closes it. |

## Creating a location

1. Open **New** at the top of the places card and choose **Place inside** the place you are on or **Place anywhere**, or use the **Add child…** box in a place's own Details. **Place inside** asks you to click the map where the new place stands, then to give it a name and a type and press **Create**; it is pinned there at once. **No pin** skips the click, and **Full form** opens the whole form described below. When the map on screen is only borrowed from a place above, or is the stand-in, there is nothing to click and you go straight to the name.
2. Set **Type**: one of 19 options (World, Plane, Continent, Region, Country, City, Town, Village, District, Building, Store, Tavern, Inn, Wilds, Room, Grounds, Dungeon, Wilderness, Other).
3. Pick a **Parent Location**, or leave it top-level.
4. Add a **Description** (rich text) and a **Player Summary**: a short plain-text line always shown to players who can see this place, even before you share the full description.
5. Add a picture if you like (its arms, sign or front door) from the square in the details card: it can be cropped with the focal-point control. It is the place's identity, not its map.
6. Set **Tags**, an optional **Era** (from/to year, the place greys out or hides outside that in-world range), and an **Ambient** theme label. The field opens a list of the labels on your ambient scenes and sounds, each showing what it would play, with **Listen** (plays on your device only). Pick one, type a new one, choose **Use the place above** to inherit from the nearest themed place it sits inside, or **Silence** to keep this place quiet on purpose. Opening a place plays nothing: its ambience plays when you press **Play ambience**, and on its own while the party is there during a session.
7. **Scope** the location to the active campaign or make it general (available in every campaign): the same toggle every homebrew entity uses.
8. Click **Create**. From then on, **Details** saves itself as you type.

## Generating a location with AI

With AI set to **Everything**, open **New** and choose **Generate a place** to open the Familiar on the right with a place card. Describe the place in **What to make**, optionally constrain it with a **Location Type** and **Parent Location**, and switch on the location art or map sketch if you want the AI to produce art alongside the write-up. Generation runs in the background: you can close the Familiar and keep working. See [AI Generation & Credits](#ai-generation-credits) for how costs are shown and charged.

**Tavern, from tables** and **Shop, from tables** are always in **New**. They open the cards that roll one for free, set in the place you have selected.

## Interactive maps and pins

The toolbar under the map holds its tools. A place that is not a site edits its map right there; only one tool is on at a time, and pressing its button again, or Esc, leaves it.

- **Measure** measures a route (see the next section).
- **Grid** lines up the grid on the picture, in place: drag the grid over it, set how many squares fit across, then press **Done**. It shows only when the place has a picture.
- **Pins** lets you move and hide pins. Whenever places inside this one have no pin yet, a slip under the map bar says **N not on the map** and lists them, with or without Pins on. Pick one, then click where it stands, or press **Place all** (see below). In a place's **Here** list, the **N not on the map** button points you to that slip. Drag a pin to move it, and each links to a direct child. Clicking a vague-container child's pin position instead offers the concrete places nested inside it, so a regional map can still pin individual towns. Each pin has its own **visible to players** flag, and every change saves as you make it. Whether players see the map at all is the **Map** switch in Reveal.
- **Map** opens the map image menu: **Replace image…**, **Remove image**, a note when the map is a moving one, and the **This is a battle map, not a region** box. A battle map is kept out of the player Atlas and offered to the battle map instead, and then the Atlas offers **Edit battle map** and **Show it in the Atlas**. A battle map, like a site, edits in the full-screen Cartographer (**Edit map**).

**Place all.** With some places still off the map, **Place all** lays a faint ghost pin on the map for each of them and writes nothing yet. Drag any ghost to where it belongs, then press **Accept** to keep them all, or **Cancel** (or Esc) to throw them away. Any place that could not be fitted is listed under **Left over**. While the ghosts are up on a wide screen, the toolbar and the list of places not on the map are hidden and both cards fold away; they come back when you finish. The same **N not on the map** button sits at the top of a place's **Here** tab and points you to that list. On a map Grimoire rolled, a place named exactly like a landmark drawn on it (say **Market Hall** or **Raven Mill**) is put on that building and its ghost is ringed; the slip says how many matched. Grimoire never guesses at near names: the others are spread over the map for you to drag.

**The party and the route.** In the places list, the place the party is in carries a small **party** tag. A gold flag, **The party**, sits on the pin of the place the party is standing in (or on the nearest pinned place above it). It is not shown on the stand-in world or on a building's floor plan. Click it to open that place. Select any other pin and a dashed line runs from the flag to it, with a chip such as "40 mi · 13 hours". Click the chip to open that place's **Travel** tab.

**The tree.** A place that has a map of its own shows a small map icon in the places card, and so does a place that is a window onto an ancestor's rolled map. A place that only borrows a map above it does not.

**An empty town.** A town, city or village with no store inside it shows **Empty: add a store** on its **Here** tab, which starts a new store inside it.

A town or a land with no hand-made map can have one rolled for it, free and without AI: see [Rolled Maps: Towns and Lands](#rolled-maps-towns-and-lands).

A site additionally shows traced room regions on the same map, with **Show** for its layers: see the Sites page.


## Measuring a route and travel time

A world, region or city map can tell you how far it is from one place to another and how long the walk takes. It needs a **scale** first.

1. Press **Measure** in the toolbar under the map. Its panel opens above the toolbar; with no scale yet, choose **Set scale**.
2. Drag the two handles onto two places whose distance you know, type the distance, and pick **Miles** or **Kilometres**. Each map keeps its own unit. Press **Save Scale**. **Edit scale** in the panel changes it later, and **Clear scale** removes it.
3. Tap the map to drop stops along your route. Tapping a pin snaps to that place, so a route from Waterdeep to Daggerford is just two taps. **Undo** removes the last stop and **Clear** starts over.

The panel shows the total distance and the travel time. Pick a **Slow**, **Normal** or **Fast** pace: the pace table is the one in the rulebook (24 miles a day at a normal pace, 30 fast, 18 slow, eight hours of travel to a day), and a fast pace costs −5 to passive Perception while a slow pace lets the party use Stealth. Press **Esc** or the close button to leave Measure.

**Add to calendar** opens a new travel event already filled in: it starts on the campaign's current in-world day, runs for as many days as the trip takes, links the destination, and puts the party members standing at the starting place on the road. You can change anything before saving. Routes are not kept; the calendar event is the record of the trip.

Measuring is for places that use pins. A building or dungeon is measured in feet on its own grid instead.

## Sharing a location with players

Click **Reveal** (the eye) in the details card to open the place's sharing panel without leaving where you are:

- **Who**: pick specific party members, or share with everyone.
- **What**: four independent toggles: **Full description**, **People here** (linked NPCs), **Map** (only offered when this place has a shareable map that isn't a battle map), and **Wares** (store/tavern/inn only).

The **Player Summary** (written in Details) is always shown to anyone who can see the place at all, regardless of the toggles above. Reveal is the only place these switches live.

## What a place holds

The details card's tabs gather what the place is carrying right now. Only the parts that apply to the place show.

- **Progress**: three buttons, **Explored**, **Cleared** and **Looted**. A press marks the place; press it again to take it back. Quests can react to these marks, and a place you walk the party into is marked Explored for you.
- **Loot**: what is waiting in the place. **Add loot** prepares an entry, and a drop sends it to the party's chat.
- **Prepared Here**: traps, dungeon features, roll tables and loot you have placed at this place.
- **Notice boards here**: the boards hung at this place, with **+ New notice board here**.
- **Roads from here**: see the next section.
- **People in the Area**, **Encounters Here** and **Currently Here** (the party members standing there).
- **Canon here**: clues and passages of your campaign canon that belong to the place, with a **Found** tick and a **Tell the party** button. See [Canon](#canon).
- **Connections**: every tie the place has to people, factions, deities and items, with **Add connection** and **In the web**. See [World Web](#world-web).
- A place with rooms also gets **Sort Into Rooms**, a quick way to move people and encounters that were put on the whole site into the room they actually live in.

## Roads and journeys

A road joins two places and says how far it is, the way a book writes "Neverwinter, 50 mi by the High Road". Roads need no map. Open a place that is not a room and find **Roads from here**.

1. Press **Add a road**.
2. In **Where does it lead?**, pick the other place.
3. Type **How far** and choose the unit (miles or km). Give it **Its name** if you like ("the coast road").
4. Choose **The going** (A road, A track, A river or The sea) and **The ground** it crosses, which slows the party if it is hard going.
5. If you have roll tables (**Library → Roll Tables**), **Its encounter table** says what may be met on the way.
6. Press **Add road**.

A road shows on both of its places. When both ends are pinned on one map with a scale, the form offers the map's straight-line distance with **Use it**, but the figure you type is the one that is kept. A road cannot be edited: remove it with the bin icon and add it again.

**From where the party stands.** When the party's place is joined to this one by roads, the **Travel** tab says how far it is, the places the way passes and how long it takes: "145 mi from Luskan, where the party is, by way of Neverwinter". With no road between them it measures a straight line on the map both lie on, when that map has a scale. You can pick the **Slow**, **Normal** or **Fast** pace and how the party travels (on foot, mounted, by sled, ship or air). Then:

- **Add to calendar** opens a travel event already filled in, as it does after measuring a route.
- **Set out** makes the journey in one go. In the **Set out for** dialog, untick anyone staying behind under **Who goes**, and press **Set out**: the travellers move to the place, the campaign's party place follows, and the calendar date moves on by the days the trip takes. A message afterwards has **Undo**.
- If the optional rule **Rations on the Road** is on, the dialog also shows the food the trip eats, and on a slow pace you can tick **Forage on the way**.
- If the roads have encounter tables, **Roll on** buttons under "On the road" roll one for a stop on the way. Whether anything happens is your call.

Players see **Roads from here** read-only on places they can see, and only to places they can see too.

## Stores, taverns and inns

These three types get a store under **Here**: add items from your Vault with quantities and optional prices, and restock directly from the place in the Atlas without opening its Details. Link a **Proprietor** NPC to put a face on the vendor: it's used as the sender name on in-chat vendor offers.

## Populating a setting or the planes

**Populate from a setting** (under **New**) seeds locations appropriate to your campaign's calendar/setting (about 70 for Faerûn, including Waterdeep and Baldur's Gate, already nested correctly). **Populate planes** seeds all 21 standard D&D cosmological planes as their own World node. Both buttons are idempotent (re-running skips anything that already exists by name) and neither counts against your plan's location cap (see [Billing & Subscription](#billing-subscription)), so a free-tier DM can populate a full setting without hitting it. Locations you add yourself still do.

## Related Locations

A place can link to others that aren't parent/child: trade routes, tunnels, two connected dungeons in different regions. Add them in the **Related** row of the place's Details; they show under **Travel** as **Related places**. An interior space (room or grounds) shows **Ways out** instead: see the Sites page.

## Reparenting and reordering

Drag a location to a new parent from its own editor's parent picker, or use the **Add child…** box, which can also re-parent an existing location by picking it from the search results. Sibling order can be set explicitly (drag-to-reorder, most visible inside a site's Rooms panel); unordered siblings sort by tier, then name.

## What your players see

Players get the same screen under **Atlas** in the Player Portal, read only: see [Player Portal: The Atlas](#player-portal-the-atlas). They see only places you have revealed to them. A place under one you have kept back is still there for them to reach.

- **Pins on hidden places are not sent.** A pin you show to players reaches them only once they have been given the place it stands for, and the Table screen shows it once the whole party has been given that place. Point at or select such a pin and its note says so.
- **Names on a rolled map.** A kept town or land map leaves off the names of the places inside it, because players see that picture. A map kept before this may still letter a hidden place's name. The pin's note tells you when it does (it cannot check an older land map); choose **Change the rolled map…** and keep it again to take the name off.
- **Your own pictures** show whatever is printed on them.

## Tips

> Set the **Type** correctly before you build anything else on a place: it decides whether the place gets a Rooms panel, a Store panel, or neither, and changing it later can strand content that no longer has a home for it.

- Related Locations and Ways out are two different mechanisms for two different questions: non-hierarchical links between named places versus a room's own doors. Don't try to make one do the other's job.

## Related

- [Sites: Maps, Rooms & Running a Dungeon](#sites-maps-rooms-running-a-dungeon)
- [Atlas: Notice Boards](#atlas-notice-boards)
- [Factions](#factions)
- [Pantheon: Gods & Deities](#pantheon-gods-deities)
- [Calendar System](#calendar-system)
- [Cartographer: Overview](#cartographer-overview)
- [Billing & Subscription](#billing-subscription)
