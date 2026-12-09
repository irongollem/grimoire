<template>
  <AppModal :open="show" size="lg" panel-class="h-[min(36.25rem,90vh)]" @close="$emit('close')">
    <ModalHeader title="Art Library" :icon="IconLibrary" tone="neutral" closeable @close="$emit('close')" />

    <!-- Body: sidebar + grid -->
    <div class="flex flex-1 min-h-0">
      <!-- Category sidebar -->
      <aside class="w-44 shrink-0 border-r border-border overflow-y-auto py-2">
        <AppButton
          v-for="cat in CATEGORIES"
          :key="cat.bucketKey"
          variant="menu"
          size="sm"
          block
          :active="activeCategory?.bucketKey === cat.bucketKey"
          :icon="cat.icon"
          :label="cat.label"
          :class="activeCategory?.bucketKey === cat.bucketKey ? 'font-semibold' : 'text-muted-foreground'"
          @click="selectCategory(cat)"
        />
      </aside>

      <!-- Image grid panel -->
      <div class="flex-1 overflow-y-auto p-3">
        <!-- No category selected yet -->
        <div
          v-if="!activeCategory"
          class="flex flex-col items-center justify-center h-full gap-2 text-muted-foreground"
        >
          <IconLibrary class="h-8 w-8 opacity-30" />
          <p class="text-body italic">Pick a category on the left.</p>
        </div>

        <!-- Loading skeleton -->
        <div v-else-if="isLoading" class="grid grid-cols-4 gap-2">
          <div
            v-for="n in 12"
            :key="n"
            class="aspect-square rounded-md bg-muted animate-pulse"
          />
        </div>

        <!-- Error -->
        <div
          v-else-if="loadError"
          class="flex items-center justify-center h-full text-destructive text-body italic"
        >
          {{ loadError }}
        </div>

        <!-- Empty state -->
        <div
          v-else-if="images.length === 0"
          class="flex flex-col items-center justify-center h-full gap-2 text-muted-foreground"
        >
          <component :is="activeCategory.icon" class="h-8 w-8 opacity-30" />
          <p class="text-body italic">No images uploaded here yet.</p>
        </div>

        <!-- Thumbnail grid -->
        <div v-else class="grid grid-cols-4 gap-2">
          <div v-for="img in images" :key="img.url" class="relative aspect-square">
            <AppButton
              variant="picture"
              size="picture"
              :tooltip="img.name"
              :disabled="deleting.has(img.name)"
              @click="pick(img.url)"
            >
              <img
                v-if="shownArt(img.url)"
                :src="img.thumbUrl"
                :alt="img.name"
                class="w-full h-full object-cover"
                loading="lazy"
                @error="($event.target as HTMLImageElement).src = img.url"
              />
            </AppButton>
            <!-- A sibling of the pick button, never inside it: a button in a button is invalid and a click here must not pick. -->
            <AppButton
              variant="ghost"
              size="icon-xs"
              class="absolute top-1 right-1 z-10 text-white hover:text-white"
              :class="CARD_OVERLAY_ACTION"
              :icon="IconDelete"
              :loading="deleting.has(img.name)"
              :tooltip="`Delete ${img.name}`"
              :aria-label="`Delete ${img.name}`"
              @click="remove(img)"
            />
          </div>
        </div>
      </div>
    </div>
  </AppModal>
</template>

<script setup lang="ts">
import { ref, watch, type Component } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import { CARD_OVERLAY_ACTION } from "@/components/common/controls/appButtonVariants";
import { useConfirm } from "@/composables/useConfirm";
import { useToast } from "@/composables/useToast";
import { useHideAiArt } from "@/composables/ai/useHideAiArt";
import AppModal from "@/components/common/overlays/AppModal.vue";
import ModalHeader from "@/components/common/overlays/ModalHeader.vue";
import {
  IconLibrary,
  IconUserRound, IconMonster, IconGem, IconGenerate,
  IconLocation, IconFaction, IconTrap, IconPuzzle,
  IconNote, IconScriptorium, IconStar, IconLoot, IconScrollText,
  IconSpecies, IconDungeon, IconDelete,
} from "@/lib/icons";
import { useAuthStore } from "@/stores/auth";
import { BUCKETS, variantPath, VARIANT_WIDTHS, getPublicUrl, type BucketKey, listOwnedPaths, releaseStoredFile } from "@/lib/storage";

// Variant files are anything containing `_w{width}` before either an extension (`.`)
// or another variant suffix (`_`). Catches `_w200.webp`, `_w200.png`, and historical
// recursive variants like `_w200_w300.png` from an old re-processing bug.
const VARIANT_FILE_RE = new RegExp(`_w(${VARIANT_WIDTHS.join("|")})(?=[._])`, "i");

interface ArtCategory {
  bucketKey: BucketKey;
  label: string;
  icon: Component;
}

interface ArtImage {
  name: string;
  url: string;
  thumbUrl: string;
}

// The picker opens on the first category. Every caller is in the Scriptorium, whose uploads and Illuminator bakes
// all land in Document Art, so that one leads: opening on NPC Art showed an empty page to anyone who had uploaded
// their pictures in the Scriptorium itself.
const CATEGORIES: ArtCategory[] = [
  { bucketKey: "assetImages",     label: "Document Art",    icon: IconScriptorium },
  { bucketKey: "npcPortraits",    label: "NPC Art",         icon: IconUserRound   },
  { bucketKey: "monsterImages",   label: "Monster Art",     icon: IconMonster     },
  { bucketKey: "locationImages",  label: "Location Art",    icon: IconLocation    },
  { bucketKey: "chronicle",       label: "Chronicle",       icon: IconNote        },
  { bucketKey: "itemImages",      label: "Item Art",        icon: IconGem         },
  { bucketKey: "spellImages",     label: "Spell Art",       icon: IconGenerate    },
  { bucketKey: "backgroundImages", label: "Background Art", icon: IconScrollText  },
  { bucketKey: "speciesImages",   label: "Species Art",     icon: IconSpecies     },
  { bucketKey: "dungeonFeatureImages", label: "Dungeon Feature Art", icon: IconDungeon },
  { bucketKey: "factionImages",   label: "Faction Emblems", icon: IconFaction     },
  { bucketKey: "pantheonEmblems", label: "Pantheon Art",    icon: IconStar        },
  { bucketKey: "lootImages",      label: "Loot Art",        icon: IconLoot        },
  { bucketKey: "trapImages",      label: "Trap Art",        icon: IconTrap        },
  { bucketKey: "puzzleImages",    label: "Puzzle Art",      icon: IconPuzzle      },
];

const props = defineProps<{ show: boolean }>();
const emit = defineEmits<{ select: [url: string]; close: [] }>();

const auth = useAuthStore();
const activeCategory = ref<ArtCategory | null>(null);
const images = ref<ArtImage[]>([]);
const isLoading = ref(false);
const loadError = ref<string | null>(null);
// Names whose delete is in flight: the tile cannot be picked or deleted twice meanwhile.
const deleting = ref<Set<string>>(new Set());
const { confirm } = useConfirm();
const toast = useToast();
const { shownArt } = useHideAiArt();

watch(
  () => props.show,
  (open) => {
    if (!open) return;
    // Re-open: back to the first category, Document Art
    activeCategory.value = null;
    images.value = [];
    loadError.value = null;
    selectCategory(CATEGORIES[0]);
  },
);

async function selectCategory(cat: ArtCategory) {
  if (activeCategory.value?.bucketKey === cat.bucketKey) return;
  activeCategory.value = cat;
  images.value = [];
  loadError.value = null;
  isLoading.value = true;

  try {
    const userId = auth.user?.id;
    if (!userId) { isLoading.value = false; return; }

    const cfg = BUCKETS[cat.bucketKey];
    // Merged across Supabase Storage AND R2 (#577 stage 2): after a bucket's
    // writes flip to R2, a raw supabase.storage.list() no longer sees new
    // uploads — the picker would silently omit exactly the images the user
    // most recently added.
    const paths = await listOwnedPaths(cat.bucketKey, userId);

    const originals = paths
      .map((path) => path.slice(userId.length + 1))
      .filter((name) => name && !name.includes("/") && !VARIANT_FILE_RE.test(name));
    images.value = originals.map((name) => {
      const path = userId + "/" + name;
      // Through the registry seam, not the raw client: the picker renders a
      // grid of thumbnails, which is exactly the traffic the CDN exists to
      // absorb (#577).
      const url = getPublicUrl(cat.bucketKey, path);
      const thumbUrl = cfg.generateVariants ? getPublicUrl(cat.bucketKey, variantPath(path, 200)) : url;
      return { name, url, thumbUrl };
    });
  } finally {
    isLoading.value = false;
  }
}

async function remove(img: ArtImage) {
  const cat = activeCategory.value;
  const userId = auth.user?.id;
  if (!cat || !userId || deleting.value.has(img.name)) return;
  const ok = await confirm(
    "This picture is deleted for good. If any record still uses it, it is kept.",
    { title: "Delete picture?", confirmLabel: "Delete" },
  );
  if (!ok) return;
  deleting.value = new Set(deleting.value).add(img.name);
  try {
    const outcome = await releaseStoredFile(cat.bucketKey, `${userId}/${img.name}`);
    if (outcome === "deleted") {
      // Only while the same category is open: the user may have switched while the call was out.
      if (activeCategory.value?.bucketKey === cat.bucketKey) {
        images.value = images.value.filter((i) => i.name !== img.name);
      }
    } else {
      toast.info("A record still uses this picture, so it was kept.");
    }
  } catch (err) {
    toast.error("Could not delete the picture. It was kept.");
    console.warn("releaseStoredFile failed", err);
  } finally {
    const next = new Set(deleting.value);
    next.delete(img.name);
    deleting.value = next;
  }
}

function pick(url: string) {
  emit("select", url);
  emit("close");
}
</script>
