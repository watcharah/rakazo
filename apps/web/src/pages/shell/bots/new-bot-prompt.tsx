import { Trans } from "@lingui/react/macro";
import { Button } from "@rakazo/ui-web";
import { Plus } from "lucide-react";

export function NewBotPrompt({ onCreate }: { onCreate: () => void }) {
  return (
    <div className="grid flex-1 place-items-center">
      <Button onClick={onCreate}>
        <Plus size={16} aria-hidden="true" />
        <Trans>New bot</Trans>
      </Button>
    </div>
  );
}
