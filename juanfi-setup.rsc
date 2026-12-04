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
#   - the site-id file the portal reads from data/site-id.txt
#
# OnLogin.txt and OnLogout.txt are NOT installed here. Paste them yourself into
# the hotspot server profile (hsprof1) as on-login and on-logout.

:local PROF "hsprof1";
:local NTP1 "216.239.35.8";
:local NTP2 "216.239.35.4";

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
# device that uses it, then never removes it. The list therefore grows forever
# and unused trial names crowd the real vouchers. Only a trial user with no live
# session is removed here, so an active trial keeps running.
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
:if ([:len [/ip firewall filter find comment="hotspot before fasttrack"]] = 0) do={
  :do { /ip firewall filter add chain=forward action=accept protocol=tcp dst-port=80,443 src-address=10.0.0.0/16 place-before="top" comment="hotspot before fasttrack" } on-error={ :log warning "setup: fasttrack rule not added" };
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
