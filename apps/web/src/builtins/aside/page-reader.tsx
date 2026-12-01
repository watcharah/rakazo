import { useLingui } from "@lingui/react/macro";
import type { PageDetail } from "@rakazo/contracts";
import { Button } from "@rakazo/ui-web";
import { Pencil } from "lucide-react";
import { IconTooltip } from "../../components/IconTooltip";
import { PagePane } from "../../components/pages/PageViewHost";

export default function PageReader({
  pageId,
  active,
  onEdit,
  onClose,
  onLoaded,
}: {
  pageId: string;
  active: boolean;
  onEdit: () => void;
  onClose: () => void;
  onLoaded: (page: PageDetail) => void;
}) {
  const { t } = useLingui();
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="aside-page-reader">
      <PagePane
        pageId={pageId}
        active={active}
        onClose={onClose}
        onLoaded={onLoaded}
        actions={(page) =>
          page.document ? (
            <IconTooltip label={t`Edit page`}>
              <Button variant="ghost" size="icon" aria-label={t`Edit page`} onClick={onEdit}>
                <Pencil className="size-4" />
              </Button>
            </IconTooltip>
          ) : null
        }
      />
    </div>
  );
}
