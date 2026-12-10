import { AppProvider, useApp } from './state';
import { Sidebar, TopBar } from './components/Shell';
import { DrawerHost } from './components/Drawer';
import { Overview } from './pages/Overview';
import { Alerts } from './pages/Alerts';
import { Calls } from './pages/Calls';
import { Orgs } from './pages/Orgs';
import { Services, Infra } from './pages/Platform';
import { Login } from './pages/Login';

const VIEWS = { overview: Overview, alerts: Alerts, calls: Calls, orgs: Orgs, services: Services, infra: Infra };

function Body() {
  const { page, user } = useApp();
  if (!user) return <Login />;
  const View = VIEWS[page] ?? Overview;
  return (
    <div className="shell">
      <Sidebar />
      <main className="main">
        <TopBar />
        <div className="content"><View /></div>
      </main>
      <DrawerHost />
    </div>
  );
}

export default function App() {
  return <AppProvider><Body /></AppProvider>;
}
