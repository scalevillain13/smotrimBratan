import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Смотрим вместе — наша комната",
  description: "Ваш уютный киносеанс, даже когда вы далеко друг от друга.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="ru"><body>{children}</body></html>;
}
