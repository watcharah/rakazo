import { i18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { useLingui } from "@lingui/react/macro";
import {
  InputRevealLabelsProvider,
  KitLabelsProvider,
  Toaster,
  TooltipProvider,
} from "@rakazo/ui-web";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { messages } from "../locales/th/messages.po";
import { AdminResourcesPage } from "./pages/AdminResourcesPage.js";
import "./styles.css";

i18n.loadAndActivate({ locale: "th", messages });
document.documentElement.dataset.theme =
  localStorage.getItem("resource-admin-theme") === "dark" ? "dark" : "light";
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <I18nProvider i18n={i18n}>
      <AdminUi />
    </I18nProvider>
  </StrictMode>,
);

function AdminUi() {
  const { t } = useLingui();
  return (
    <KitLabelsProvider close={t`ปิด`} loading={t`กำลังโหลด`}>
      <InputRevealLabelsProvider show={t`แสดงรหัสผ่าน`} hide={t`ซ่อนรหัสผ่าน`}>
        <TooltipProvider>
          <AdminResourcesPage />
          <Toaster />
        </TooltipProvider>
      </InputRevealLabelsProvider>
    </KitLabelsProvider>
  );
}
