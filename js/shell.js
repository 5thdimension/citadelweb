        if (target === 'desktop') {
            if (EDITION === 'cloud') renderNativeApp(appUrl('/apps/hud/index.html'), 'Personal HUD');
            else renderNativeApp(appUrl('/apps/cockpit/index.html'), 'Cockpit');
        }
        else if (target === 'home') renderDashboard();
        else if (target === 'apps') renderApps();
        else if (target === 'user') renderUser();
        else if (target === 'hud') renderNativeApp(appUrl('/apps/hud/index.html'), 'HUD');
        else if (EDITION === 'cloud') renderNativeApp(appUrl('/apps/hud/index.html'), 'HUD');
