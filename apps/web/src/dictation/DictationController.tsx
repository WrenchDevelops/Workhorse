import { useAtomValue } from "@effect/atom-react";
import { useEffect } from "react";
import { resolveShortcutCommand } from "../keybindings";
import { primaryServerKeybindingsAtom } from "../state/server";
import { isCommandPaletteOpen } from "../commandPaletteContext";
import { DictationHud } from "./DictationHud";
import { toggleDictation } from "./speechDictation";

/** Global dictation HUD + keybinding listener (OpenWhispr-inspired mic bar). */
export function DictationController() {
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (isCommandPaletteOpen()) return;
      const command = resolveShortcutCommand(event, keybindings);
      if (command !== "dictation.toggle") return;
      event.preventDefault();
      event.stopPropagation();
      toggleDictation();
    };

    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [keybindings]);

  return <DictationHud />;
}
