import { Suspense, lazy } from "react";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { ThemeProvider } from "./context/ThemeContext";
import { CurrencyProvider } from "./context/CurrencyContext";
import { AudioProvider } from "./context/AudioContext";
import { AuthProvider } from "./context/AuthContext";
import { CompareProvider } from "./context/CompareContext";
import { ToastProvider } from "./context/ToastContext";
import { StudioTopBar } from "./components/layout/StudioTopBar";
import { CommandPalette } from "./components/ui/CommandPalette";
import { CompareDrawer } from "./components/catalog/CompareDrawer";
import { LotMapPage } from "./pages/LotMapPage";
import { LotDetailPage } from "./pages/LotDetailPage";
import { CatalogPage } from "./pages/CatalogPage";
import { LoginPage } from "./pages/LoginPage";
import { BidderDashboardPage } from "./pages/BidderDashboardPage";
import { ConsignorPage } from "./pages/ConsignorPage";
import { AdminPage } from "./pages/AdminPage";
import { VerifyCertificatePage } from "./pages/VerifyCertificatePage";

const EveningSalePage = lazy(() =>
  import("./pages/EveningSalePage").then((m) => ({ default: m.EveningSalePage })),
);

export default function App() {
  return (
    <BrowserRouter>
      <ThemeProvider>
        <CurrencyProvider>
          <AudioProvider>
          <AuthProvider>
            <ToastProvider>
              <CompareProvider>
              <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)]">
                <StudioTopBar />
                <CommandPalette />
                <CompareDrawer />
                <Routes>
                  {/* Full-bleed interactive Lot Location Map Explorer */}
                  <Route path="/" element={<LotMapPage />} />
                  {/* Live Evening Sale Auctioneer Stage */}
                  <Route
                    path="/evening-sale"
                    element={
                      <Suspense
                        fallback={
                          <main className="pt-28 text-center font-serif text-2xl text-[var(--text-muted)]">
                            Entering Geneva Evening Saleroom…
                          </main>
                        }
                      >
                        <EveningSalePage />
                      </Suspense>
                    }
                  />
                  {/* Magazine-grade editorial Lot Detail + framed 3D Glass Vitrine */}
                  <Route path="/lots/:lotId" element={<LotDetailPage />} />
                  {/* Public SHA-256 Certificate Verification Page */}
                  <Route
                    path="/verify/:certHash"
                    element={
                      <main className="pt-16">
                        <VerifyCertificatePage />
                      </main>
                    }
                  />
                  {/* Clean editorial secondary pages */}
                  <Route
                    path="/catalog"
                    element={
                      <main className="pt-16">
                        <CatalogPage />
                      </main>
                    }
                  />
                  <Route
                    path="/login"
                    element={
                      <main className="pt-16">
                        <LoginPage />
                      </main>
                    }
                  />
                  <Route
                    path="/dashboard"
                    element={
                      <main className="pt-16">
                        <BidderDashboardPage />
                      </main>
                    }
                  />
                  <Route
                    path="/consignor"
                    element={
                      <main className="pt-16">
                        <ConsignorPage />
                      </main>
                    }
                  />
                  <Route
                    path="/admin"
                    element={
                      <main className="pt-16">
                        <AdminPage />
                      </main>
                    }
                  />
                  <Route path="*" element={<LotMapPage />} />
                </Routes>
              </div>
              </CompareProvider>
            </ToastProvider>
          </AuthProvider>
          </AudioProvider>
        </CurrencyProvider>
      </ThemeProvider>
    </BrowserRouter>
  );
}
