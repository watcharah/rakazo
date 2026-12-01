export type DesktopAsideBounds = { x: number; y: number; width: number; height: number };
export type DesktopAsideEvent =
  | {
      id: string;
      type: "browser";
      url: string;
      title: string;
      back: boolean;
      forward: boolean;
      failed: boolean;
    }
  | { id: string; type: "output"; data: string }
  | { id: string; type: "exit" };

export interface DesktopAside {
  open: (input: { id: string; kind: "browser" | "terminal"; url?: string }) => Promise<boolean>;
  close: (id: string) => Promise<void>;
  viewport: (id: string, bounds: DesktopAsideBounds | null) => Promise<void>;
  navigate: (id: string, action: "back" | "forward" | "reload" | string) => Promise<boolean>;
  write: (id: string, data: string) => Promise<void>;
  resize: (id: string, cols: number, rows: number) => Promise<void>;
  acknowledge: (id: string, size: number) => Promise<void>;
  onEvent: (listener: (event: DesktopAsideEvent) => void) => () => void;
}
