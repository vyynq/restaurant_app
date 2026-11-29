import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Copilote de marge",
  description: "La marge réelle de chaque plat, à partir de vos factures fournisseurs.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="fr" className="h-full antialiased">
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
