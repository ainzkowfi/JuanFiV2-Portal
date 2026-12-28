# JuanFiV2-Portal setup.
# Import once:  /import juanfi-setup.rsc
#
# This script does exactly these things, nothing else:
#   - NTP client (RouterOS 6 and 7 syntax)
#   - time zone Asia/Manila
#   - hotspot profile login-by + trial
#   - default user profile idle-timeout / keepalive-timeout / status-autorefresh
#   - trial users the hotspot's own trial left behind
#   - FastTrack bypass rule for the hotspot subnets
#   - walled-garden / ip-binding / input rules so the vendo stays reachable
#     while nobody is logged in (edit VENDO below for another address)
#   - the site-id file the portal reads from data/site-id.txt
#   - a scheduler that keeps that file present (at boot, then every 1h)
#
# OnLogin.txt and OnLogout.txt are NOT installed here. Paste them yourself into
# the hotspot server profile (hsprof1) as on-login and on-logout.

:local PROF "hsprof1";
:local NTP1 "216.239.35.8";
:local NTP2 "216.239.35.4";
# the vendo's static address (static in the JuanFi admin panel)
:local VENDO "10.0.0.254";
# optional: the vendo's MAC (AA:BB:CC:DD:EE:FF). When set, the bypass and the
# input rule only match that device, not anyone who takes its IP.
:local VENDOMAC "";

:put "=== JuanFiV2 setup ===";
:local fails 0;
:do { /export file=jf-backup-before-setup } on-error={ :put "      backup: FAILED"; :set fails ($fails + 1); :log warning "setup: config backup not written" };
:put "[1/8] Finding hotspot files...";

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
:put ("      folder: " . $HSFilePath);
:if ([/file find name=($HSFilePath . "/portal.html")] = "") do={
  :put "      FAILED: portal.html not found"; :set fails ($fails + 1);
  :log warning ("setup: no portal.html under " . $HSFilePath);
} else={ :put "      OK" };

# --- NTP + timezone ---
:put "[2/8] Setting NTP and time zone...";
:local rosV "";
:do { :set rosV [:pick [/system resource get version] 0 1] } on-error={ :set rosV "" };
:local ntpCmd "";
:if ($rosV = "7") do={ :set ntpCmd ("/system ntp client set enabled=yes servers=" . $NTP1 . "," . $NTP2) } else={ :set ntpCmd ("/system ntp client set enabled=yes primary-ntp=" . $NTP1 . " secondary-ntp=" . $NTP2) };
:do { :local ntpFn [:parse $ntpCmd]; $ntpFn; :put "      NTP: OK" } on-error={ :put "      NTP: FAILED"; :set fails ($fails + 1); :log warning "setup: NTP not configurable" };
:do { /system clock set time-zone-name=Asia/Manila; :put "      time zone: OK" } on-error={ :put "      time zone: FAILED"; :set fails ($fails + 1); :log warning "setup: timezone not set" };

# --- hotspot profile: login-by + trial ---
:put "[3/8] Setting hotspot profile...";
:if ([:len [/ip hotspot profile find name=$PROF]] = 0) do={
  :put ("      FAILED: no hotspot profile named " . $PROF); :set fails ($fails + 1);
  :log warning ("setup: no hotspot profile named " . $PROF);
} else={
  :do { /ip hotspot profile set [find name=$PROF] login-by=http-chap,http-pap,trial trial-user-profile=default; :put "      login methods: OK" } on-error={ :put "      login methods: FAILED"; :set fails ($fails + 1); :log warning "setup: login-by not set" };
  # trial uptime is version-specific, so it is set separately
  :do { /ip hotspot profile set [find name=$PROF] trial-uptime-limit=5m trial-uptime-reset=1d; :put "      trial time: OK" } on-error={ :put "      trial time: FAILED"; :set fails ($fails + 1); :log warning "setup: trial-uptime not set" };
};

# --- default user profile: idle + keepalive + status autorefresh ---
:put "[4/8] Setting default user profile...";
:if ([:len [/ip hotspot user profile find name="default"]] = 0) do={
  :put "      FAILED: no user profile named default"; :set fails ($fails + 1);
  :log warning "setup: no user profile named default";
} else={
  :do { /ip hotspot user profile set [find name="default"] idle-timeout=none keepalive-timeout=30s status-autorefresh=1m; :put "      OK" } on-error={ :put "      FAILED"; :set fails ($fails + 1); :log warning "setup: default user profile not set" };
};

# --- user profiles: shared-users is deliberately left alone ---
# This used to raise every profile to shared-users=2 so a second device could
# log in on the same code and OnLogin dropped the older session. That take-over
# block is gone: at 2, two phones share one code's remaining time and neither
# the customer nor the portal can tell which device is spending it. At the
# stock value of 1 the second login is refused and the portal says the code is
# in use -- which is the truth. Nothing here changes the value.

# --- trial users left behind by the hotspot's own trial ---
# login-by still contains trial, and RouterOS adds a "T-<mac>" user for every
# device that uses it, then never removes it. The list therefore grows forever
# and unused trial names crowd the real vouchers. Only a trial user with no live
# session is removed here, so an active trial keeps running.
:put "[5/8] Removing leftover trial users...";
:local removed 0;
:foreach jfTU in=[/ip hotspot user find] do={
  :do {
    :local jfTName [/ip hotspot user get $jfTU name];
    :if ([:pick $jfTName 0 2] = "T-") do={
      :if ([:len [/ip hotspot active find user=$jfTName]] = 0) do={
        /ip hotspot user remove $jfTU;
        :set removed ($removed + 1);
      }
    }
  } on-error={ :put "      FAILED: a trial user was not removed"; :set fails ($fails + 1); :log warning "setup: a trial user was not removed" }
};
:put ("      done, removed: " . $removed);

# --- FastTrack bypass for the hotspot subnets ---
:put "[6/8] Adding FastTrack bypass rule...";
:if ([:len [/ip firewall filter find comment="hotspot before fasttrack"]] = 0) do={
  :do {
    :local r [/ip firewall filter add chain=forward action=accept protocol=tcp dst-port=80,443 src-address=10.0.0.0/16 comment="hotspot before fasttrack"];
    :local top [:pick [/ip firewall filter find where !dynamic] 0];
    :if ($top != $r) do={ /ip firewall filter move $r destination=$top };
    :put "      OK";
  } on-error={ :put "      FAILED"; :set fails ($fails + 1); :log warning "setup: fasttrack rule not added" };
} else={ :put "      already there, skipped" };
# only internet-bound traffic, so your own forward drop rules still apply
:if ([:len [/interface list find name="WAN"]] > 0) do={
  :do { /ip firewall filter set [find comment="hotspot before fasttrack"] out-interface-list=WAN; :put "      limited to WAN: OK" } on-error={ :put "      limited to WAN: FAILED"; :set fails ($fails + 1) };
} else={ :put "      NOTE: no interface list named WAN, rule is not limited" };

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
:put ("[7/8] Allowing vendo " . $VENDO . "...");
:if ([:len [/ip hotspot walled-garden ip find dst-address=$VENDO]] = 0) do={
  :do { /ip hotspot walled-garden ip add action=accept dst-address=$VENDO comment="vendo"; :put "      walled-garden: added" } on-error={ :put "      walled-garden: FAILED"; :set fails ($fails + 1); :log warning "setup: vendo walled-garden not added" }
} else={
  :do { /ip hotspot walled-garden ip set [find dst-address=$VENDO] action=accept disabled=no; :put "      walled-garden: updated" } on-error={ :put "      walled-garden: FAILED"; :set fails ($fails + 1); :log warning "setup: vendo walled-garden not updated" }
};
# bypassed, so the vendo's own traffic is not held at the login page either
:if ([:len [/ip hotspot ip-binding find address=$VENDO]] = 0) do={
  :do { /ip hotspot ip-binding add address=$VENDO type=bypassed comment="vendo"; :put "      ip-binding: added" } on-error={ :put "      ip-binding: FAILED"; :set fails ($fails + 1); :log warning "setup: vendo ip-binding not added" }
} else={ :put "      ip-binding: already there" };
# and the vendo may reach the router itself (API, DNS) with nobody logged in
:if ([:len [/ip firewall filter find chain=input comment="vendo" src-address=$VENDO]] = 0) do={
  :do {
    :local r [/ip firewall filter add chain=input action=accept src-address=$VENDO comment="vendo"];
    :local top [:pick [/ip firewall filter find where !dynamic] 0];
    :if ($top != $r) do={ /ip firewall filter move $r destination=$top };
    :put "      input rule: added";
  } on-error={ :put "      input rule: FAILED"; :set fails ($fails + 1); :log warning "setup: vendo input rule not added" };
} else={ :put "      input rule: already there" };
:if ($VENDOMAC != "") do={
  :do {
    /ip hotspot ip-binding set [find address=$VENDO] mac-address=$VENDOMAC;
    /ip firewall filter set [find chain=input comment="vendo" src-address=$VENDO] src-mac-address=$VENDOMAC;
    :put "      MAC lock: OK";
  } on-error={ :put "      MAC lock: FAILED"; :set fails ($fails + 1); :log warning "setup: vendo MAC lock not applied" };
};

# --- site id (written once, never overwritten) ---
:put "[8/8] Writing site-id and scheduler (may take a few seconds)...";
:local siteFile ($dataDir . "/site-id.txt");
:local siteOld "";
:do { :set siteOld [/file get [find name=$siteFile] contents] } on-error={ :set siteOld "" };
:if ($siteOld = "") do={
  :if ([/file find name=$dataDir] = "") do={
    :do { /file print file=($dataDir . "/.keep") where name="dummyfile" } on-error={};
    :local mkWait 15;
    :while (($mkWait > 0) and ([/file find name=($dataDir . "/.keep")] = "")) do={ :set mkWait ($mkWait - 1); :delay 200ms };
    :do { /file remove ($dataDir . "/.keep") } on-error={};
  };
  :local sn "";
  :do { :set sn [/system routerboard get serial-number] } on-error={};
  :if ([:len $sn] < 4) do={ :set sn $PROF };
  :do { /file print file=$siteFile where name="dummyfile" } on-error={};
  :local y 25;
  :while (($y > 0) and ([/file find name=$siteFile] = "")) do={ :set y ($y - 1); :delay 200ms };
  :do { /file set $siteFile contents=$sn } on-error={ :log warning "setup: site-id not written" };
};

# --- site-id keeper: a scheduler writes site-id.txt at boot and every 1h ---
# The portal reads /data/site-id.txt to scope its pause/login data to this
# router. If the file is missing the portal blocks everything, so a small
# script keeps it present. It checks the known paths first and exits when the
# file already has text, so the normal run does not scan hotspot profiles.
:local siteScript "juanfi-site-id";
:if ([:len [/system script find name=$siteScript]] > 0) do={ /system script remove [find name=$siteScript] };
/system script add name=$siteScript policy=read,write,ftp,test source={
  :local existing "";
  :do { :set existing [/file get [find name="flash/hotspot/data/site-id.txt"] contents] } on-error={ :set existing "" };
  :if ($existing = "") do={
    :do { :set existing [/file get [find name="hotspot/data/site-id.txt"] contents] } on-error={ :set existing "" };
  };
  :if ($existing = "") do={
    :local sn "";
    :do { :set sn [/system routerboard get serial-number] } on-error={};
    :if ([:len $sn] < 4) do={ :set sn "hsprof1" };
    # use whichever folder really holds the portal, whatever the profile is called
    :local hsDir "";
    :do { :set hsDir [/ip hotspot profile get [find name="hsprof1"] html-directory] } on-error={ :set hsDir "" };
    :if (($hsDir = "") or ([/file find name=($hsDir . "/portal.html")] = "")) do={
      :foreach c in={"flash/hotspot"; "hotspot"} do={
        :if (($hsDir = "") and ([/file find name=($c . "/portal.html")] != "")) do={ :set hsDir $c };
      };
    };
    :foreach p in=[/ip hotspot profile find] do={
      :do {
        :local d [/ip hotspot profile get $p html-directory];
        :if (($hsDir = "") and ([/file find name=($d . "/portal.html")] != "")) do={ :set hsDir $d };
      } on-error={};
    };
    :if ($hsDir = "") do={ :set hsDir "hotspot" };
    :local dataDir ($hsDir . "/data");
    :if ([/file find name=$dataDir] = "") do={
      :do { /file print file=($dataDir . "/.keep") where name="dummyfile" } on-error={};
      :local w 15;
      :while (($w > 0) and ([/file find name=($dataDir . "/.keep")] = "")) do={ :set w ($w - 1); :delay 200ms };
      :do { /file remove ($dataDir . "/.keep") } on-error={};
    };
    :local f ($dataDir . "/site-id.txt");
    :if ([/file find name=$f] = "") do={
      :do { /file print file=$f where name="dummyfile" } on-error={};
      :local y 25;
      :while (($y > 0) and ([/file find name=$f] = "")) do={ :set y ($y - 1); :delay 200ms };
    };
    # write only when empty: spares the flash and keeps a custom id
    :local cur "";
    :do { :set cur [/file get [find name=$f] contents] } on-error={};
    :if ($cur = "") do={
      :do { /file set $f contents=$sn } on-error={ :log warning "site-id scheduler: write failed" };
    };
  };
};
:foreach s in={"juanfi-site-id-boot";"juanfi-site-id"} do={
  :if ([:len [/system scheduler find name=$s]] > 0) do={ /system scheduler remove [find name=$s] };
};
/system scheduler add name="juanfi-site-id" start-time=startup interval=1h on-event="/system script run juanfi-site-id" policy=read,write,ftp,test;

# --- done ---
:do { :put ("      site-id: " . [/file get [find name=$siteFile] contents]) } on-error={ :put "      site-id: FAILED (missing)"; :set fails ($fails + 1) };
:if ([:len [/system scheduler find name~"juanfi-site-id"]] = 1) do={ :put "      scheduler: OK" } else={ :put "      scheduler: FAILED"; :set fails ($fails + 1) };
:put ([/system clock get date] . " " . [/system clock get time]);
:if ($fails = 0) do={ :put "=== DONE: all steps OK ===" } else={ :put ("=== DONE with " . $fails . " problem(s), see FAILED lines above ===") };
