# JuanFiV2-Portal setup.
# Import once:  /import juanfi-setup.rsc
#
# This script does exactly these things, nothing else:
#   - a config backup first, so a bad import can be rolled back
#   - NTP client (RouterOS 6 and 7 syntax)
#   - time zone Asia/Manila
#   - hotspot profile login-by + trial
#   - default user profile idle-timeout / keepalive-timeout / status-autorefresh
#   - trial users the hotspot's own trial left behind
#   - FastTrack bypass rule for the hotspot subnets
#   - walled-garden / ip-binding / input rules so the vendo stays reachable
#     while nobody is logged in (edit VENDO below for another address)
#   - the site-id file the portal reads from data/site-id.txt
#
# OnLogin.txt and OnLogout.txt are NOT installed here. Paste them yourself into
# the hotspot server profile (hsprof1) as on-login and on-logout.

:local PROF "hsprof1";
:local NTP1 "216.239.35.8";
:local NTP2 "216.239.35.4";
# the vendo's static address (static in the JuanFi admin panel)
:local VENDO "10.0.0.254";

:put "=== JuanFiV2 setup ===";

# --- config backup ---
# Every section below is a setting, and a wrong import used to mean re-entering
# the whole hotspot by hand. /export writes the current configuration to a
# readable .rsc on the router BEFORE anything here is touched; put it back with
# /import jf-backup-before-setup.rsc. It overwrites the previous backup, so the
# file always names the state just before the latest import. Passwords are
# masked in an export, so keep the admin password somewhere else as well.
:do { /export file=jf-backup-before-setup } on-error={ :log warning "setup: config backup not written" };

# --- hotspot html directory: only needed so the site-id file lands where the
# --- portal looks for it. Reads the profile, then probes the usual folders.
:local HSFilePath "";
:do { :set HSFilePath [/ip hotspot profile get [find name=$PROF] html-directory] } on-error={ :set HSFilePath "" };
:if (($HSFilePath = "") or ([/file find name=($HSFilePath . "/portal.html")] = "")) do={
  :local cand "";
  :foreach c in={"flash/hotspot"; "hotspot"} do={
    :if ($cand = "") do={
      :foreach f in={"portal.html"; "login.html"; "status.html"} do={
        :if (($cand = "") and ([/file find name=($c . "/" . $f)] != "")) do={ :set cand $c };
      };
    };
  };
  :if ($cand != "") do={ :set HSFilePath $cand };
};
:if ($HSFilePath = "") do={ :set HSFilePath "hotspot" };
:local dataDir ($HSFilePath . "/data");
:put ("portal files = " . $HSFilePath);
:if ([/file find name=($HSFilePath . "/portal.html")] = "") do={ :log warning ("setup: no portal.html under " . $HSFilePath) };

# --- NTP + timezone ---
:local rosV "";
:do { :set rosV [:pick [/system resource get version] 0 1] } on-error={ :set rosV "" };
:local ntpCmd "";
:if ($rosV = "7") do={ :set ntpCmd ("/system ntp client set enabled=yes servers=" . $NTP1 . "," . $NTP2) } else={ :set ntpCmd ("/system ntp client set enabled=yes primary-ntp=" . $NTP1 . " secondary-ntp=" . $NTP2) };
:do { :local ntpFn [:parse $ntpCmd]; $ntpFn } on-error={ :log warning "setup: NTP not configurable" };
:do { /system clock set time-zone-name=Asia/Manila } on-error={ :log warning "setup: timezone not set" };

# --- hotspot profile: login-by + trial ---
:do { /ip hotspot profile set [find name=$PROF] login-by=http-chap,http-pap,trial trial-uptime=5m/1d trial-user-profile=default } on-error={ :log warning ("setup: no hotspot profile named " . $PROF) };

# --- default user profile: idle + keepalive + status autorefresh ---
:do { /ip hotspot user profile set [find name="default"] idle-timeout=none keepalive-timeout=30s status-autorefresh=1m } on-error={ :log warning "setup: no user profile named default" };

# --- user profiles: shared-users is deliberately left alone ---
# This used to raise every profile to shared-users=2 so a second device could
# log in on the same code and OnLogin dropped the older session. That take-over
# block is gone: at 2, two phones share one code's remaining time and neither
# the customer nor the portal can tell which device is spending it. At the
# stock value of 1 the second login is refused and the portal says the code is
# in use -- which is the truth. Nothing here changes the value.

# --- trial users left behind by the hotspot's own trial ---
# login-by still contains trial, and RouterOS adds a "T-<mac>" user for every
# device that uses it, then never removes it. Only a trial user with no live
# session is removed here, so an active trial keeps running. This runs once per
# import: the list keeps growing afterwards, so re-run the import (or remove T-
# users by hand) when it gets long.
:foreach jfTU in=[/ip hotspot user find] do={
  :do {
    :local jfTName [/ip hotspot user get $jfTU name];
    :if ([:pick $jfTName 0 2] = "T-") do={
      :if ([:len [/ip hotspot active find user=$jfTName]] = 0) do={
        /ip hotspot user remove $jfTU
      }
    }
  } on-error={ :log warning "setup: a trial user was not removed" }
};

# --- FastTrack bypass for the hotspot subnets ---
# Only when FastTrack is actually in use: a router without the fasttrack rule
# needs nothing. A plain accept at the top of forward would run before the
# hotspot jump and let clients out without logging in, so it is scoped to
# established traffic and placed right before the fasttrack rule.
:local ftRules [/ip firewall filter find action=fasttrack-connection];
:if ([:len $ftRules] > 0) do={
  :if ([:len [/ip firewall filter find comment="hotspot before fasttrack"]] = 0) do={
    :local ftFirst [:pick $ftRules 0];
    :do { /ip firewall filter add chain=forward action=accept connection-state=established,related protocol=tcp dst-port=80,443 src-address=10.0.0.0/16 place-before=$ftFirst comment="hotspot before fasttrack" } on-error={ :log warning "setup: fasttrack rule not added" };
  };
} else={ :put "no fasttrack rule: nothing to bypass" };

# --- the vendo must be reachable before anyone logs in ---
# The rate list on the login page is read straight from the vendo by a phone
# that is not logged in yet. A hotspot intercepts web requests from such a
# phone and answers with the login page, so the portal's GET to
# http://<vendo>/getRates comes back as the portal, the rates never render, and
# the vendo's own admin page looks unreachable -- which is exactly what happens
# with the internet down, when every phone is back in the not-logged-in state.
# JuanFi's own setup allowlists the vendo for this; the three rules below are
# the same ones, kept here so they survive a fresh hotspot build. Run the
# script once per vendo address in a multi-vendo site.
:if ([:len [/ip hotspot walled-garden ip find dst-address=$VENDO]] = 0) do={
  :do { /ip hotspot walled-garden ip add action=accept dst-address=$VENDO comment="vendo" } on-error={ :log warning "setup: vendo walled-garden not added" }
} else={
  :do { /ip hotspot walled-garden ip set [find dst-address=$VENDO] action=accept disabled=no } on-error={ :log warning "setup: vendo walled-garden not updated" }
};
# bypassed, so the vendo's own traffic is not held at the login page either
:if ([:len [/ip hotspot ip-binding find address=$VENDO]] = 0) do={
  :do { /ip hotspot ip-binding add address=$VENDO type=bypassed comment="vendo" } on-error={ :log warning "setup: vendo ip-binding not added" }
};
# and the vendo may reach the router itself (API, DNS) with nobody logged in
:if ([:len [/ip firewall filter find chain=input comment="vendo"]] = 0) do={
  :do { /ip firewall filter add chain=input action=accept src-address=$VENDO place-before=0 comment="vendo" } on-error={ :log warning "setup: vendo input rule not added" }
};

# --- site id (written once, never overwritten) ---
:local siteFile ($dataDir . "/site-id.txt");
:local siteOld "";
:do { :set siteOld [/file get [find name=$siteFile] contents] } on-error={ :set siteOld "" };
:if ($siteOld = "") do={
  :if ([/file find name=$dataDir] = "") do={
    :do { /file print file=($dataDir . "/.keep") where name="dummyfile" } on-error={};
    :local mkWait 3;
    :while (($mkWait > 0) and ([/file find name=($dataDir . "/.keep")] = "")) do={ :set mkWait ($mkWait - 1); :delay 1s };
    :do { /file remove ($dataDir . "/.keep") } on-error={};
  };
  :local sn "";
  :do { :set sn [/system routerboard get serial-number] } on-error={};
  :if ([:len $sn] < 4) do={ :set sn $PROF };
  :do { /file print file=$siteFile where name="dummyfile" } on-error={};
  :local y 5;
  :while (($y > 0) and ([/file find name=$siteFile] = "")) do={ :set y ($y - 1); :delay 1s };
  :do { /file set $siteFile contents=$sn } on-error={ :log warning "setup: site-id not written" };
};

# --- done ---
:put ([/system clock get date] . " " . [/system clock get time]);
:do { :put ("site-id  = " . [/file get [find name=$siteFile] contents]) } on-error={ :put "site-id  = MISSING" };
:put "=== juanfi-setup done ===";
