import type {Metadata} from "next";
import type {ReactNode} from "react";
import "leaflet/dist/leaflet.css";
import "../public/style.css";

export const metadata: Metadata = {title: process.env.APP_NAME || "여행방"};
export default function Layout({children}: {children: ReactNode}) {
  return <html lang="ko"><body>{children}</body></html>;
}
