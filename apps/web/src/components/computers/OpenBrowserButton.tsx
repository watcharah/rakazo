import { useLingui } from "@lingui/react/macro";
import { Button, toast } from "@rakazo/ui-web";
import { Globe } from "lucide-react";
import { useSave } from "../../lib/query/query";
import { errorText } from "../../lib/query/user-error";
import { IconTooltip } from "../IconTooltip";

/** Opens the same server browser the bot's page tools control. */
export function OpenBrowserButton({
  botId,
  onOpenComputer,
}: {
  botId: string;
  onOpenComputer: (botId: string) => Promise<boolean>;
}) {
  const { t } = useLingui();
  const open = useSave({
    save: async (_input: undefined, rpc) => {
      if (await onOpenComputer(botId)) await rpc.computer.openBrowser({ botId });
    },
    onFailed: (error) => toast.error(errorText(error, t`Could not open browser`)),
  });
  return (
    <IconTooltip label={t`Open browser`}>
      <Button
        variant="floating"
        size="icon-lg"
        aria-label={t`Open browser`}
        data-testid="open-browser"
        className="app-no-drag"
        disabled={open.pending}
        onClick={() => open.run(undefined)}
      >
        <Globe strokeWidth={1.75} className="size-4.5" aria-hidden="true" />
      </Button>
    </IconTooltip>
  );
}
