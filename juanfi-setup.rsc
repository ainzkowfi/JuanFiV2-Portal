
:local PROF "hsprof1";
:local NTP1 "216.239.35.8";
:local NTP2 "216.239.35.4";
:local VENDO "10.0.0.254";

:put "=== JuanFiV2 setup ===";

:do { /export file=jf-backup-before-setup } on-error={ :log warning "setup: config backup not written" };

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

:local rosV "";
:do { :set rosV [:pick [/system resource get version] 0 1] } on-error={ :set rosV "" };
:local ntpCmd "";
:if ($rosV = "7") do={ :set ntpCmd ("/system ntp client set enabled=yes servers=" . $NTP1 . "," . $NTP2) } else={ :set ntpCmd ("/system ntp client set enabled=yes primary-ntp=" . $NTP1 . " secondary-ntp=" . $NTP2) };
:do { :local ntpFn [:parse $ntpCmd]; $ntpFn } on-error={ :log warning "setup: NTP not configurable" };
:do { /system clock set time-zone-name=Asia/Manila } on-error={ :log warning "setup: timezone not set" };

:do { /ip hotspot profile set [find name=$PROF] login-by=http-chap,http-pap,trial trial-uptime=5m/1d trial-user-profile=default } on-error={ :log warning ("setup: no hotspot profile named " . $PROF) };

:do { /ip hotspot user profile set [find name="default"] idle-timeout=none keepalive-timeout=30s status-autorefresh=1m } on-error={ :log warning "setup: no user profile named default" };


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

:if ([:len [/ip firewall filter find comment="hotspot before fasttrack"]] = 0) do={
  :do { /ip firewall filter add chain=forward action=accept protocol=tcp dst-port=80,443 src-address=10.0.0.0/16 place-before="top" comment="hotspot before fasttrack" } on-error={ :log warning "setup: fasttrack rule not added" };
};

:if ([:len [/ip hotspot walled-garden ip find dst-address=$VENDO]] = 0) do={
  :do { /ip hotspot walled-garden ip add action=accept dst-address=$VENDO comment="vendo" } on-error={ :log warning "setup: vendo walled-garden not added" }
} else={
  :do { /ip hotspot walled-garden ip set [find dst-address=$VENDO] action=accept disabled=no } on-error={ :log warning "setup: vendo walled-garden not updated" }
};
:if ([:len [/ip hotspot ip-binding find address=$VENDO]] = 0) do={
  :do { /ip hotspot ip-binding add address=$VENDO type=bypassed comment="vendo" } on-error={ :log warning "setup: vendo ip-binding not added" }
};
:if ([:len [/ip firewall filter find chain=input comment="vendo"]] = 0) do={
  :do { /ip firewall filter add chain=input action=accept src-address=$VENDO place-before=0 comment="vendo" } on-error={ :log warning "setup: vendo input rule not added" }
};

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

:put ([/system clock get date] . " " . [/system clock get time]);
:do { :put ("site-id  = " . [/file get [find name=$siteFile] contents]) } on-error={ :put "site-id  = MISSING" };
:put "=== juanfi-setup done ===";
