# JuanFiV2 Portal - manual stale-user cleaner.
#
# Run by hand only: /import CleanUsers.rsc
# This script is not called by setup, OnLogin, OnLogout, or any scheduler.
#
# Safe by default: APPLY is false. The first run only lists candidates and
# counts. Nothing is deleted until APPLY is changed to true.
#
# Delete rule (all must pass):
#   - local, enabled hotspot user (not dynamic, not "default", not "T-" trial)
#   - limit-uptime is greater than 0s
#   - used uptime is at least limit-uptime (no time left)
#   - no active hotspot session
#   - no validity scheduler with the user's name
#   - comment is empty (an unread sale comment protects an unused voucher)
#   - no data/*.txt file starts with "<name>#" (protects paused/normal code)
#
# The script removes only the matching /ip hotspot user row. It never removes
# active sessions, cookies, schedulers, data files, profiles, or settings.
# It rechecks the user right before delete in case the user changed mid-run.

:local APPLY false;
:local MAX_DELETE 100;

# --- hotspot html folder (same probe as OnLogin.txt / OnLogout.txt) ---
:local HSFilePath "";
:foreach jfCand in={"flash/hotspot"; "hotspot"} do={
  :if ($HSFilePath = "") do={
    :if ([/file find name=($jfCand . "/login.html")] != "") do={ :set HSFilePath $jfCand };
  };
};
:if ($HSFilePath = "") do={ :set HSFilePath "hotspot" };
:local jfDataPrefix ($HSFilePath . "/data/");

# --- codes that still own a data file are protected ---
# data/<mac>.txt holds "<code>#..." or "<code>#paused#...", so the first token
# before "#" is the code. Store all codes in one "|code|" string for lookup.
:local jfProtected "|";
:local jfProtCount 0;
:foreach jfFileId in=[/file find] do={
  :local jfFileName "";
  :do { :set jfFileName [/file get $jfFileId name] } on-error={};
  :if (([:len $jfFileName] > [:len $jfDataPrefix]) and ([:pick $jfFileName 0 [:len $jfDataPrefix]] = $jfDataPrefix)) do={
    :if ([:pick $jfFileName ([:len $jfFileName] - 4) [:len $jfFileName]] = ".txt") do={
      :do {
        :local jfContents [/file get $jfFileId contents];
        :local jfHash [:find $jfContents "#"];
        :if ([:typeof $jfHash] = "num") do={
          :if ($jfHash > 0) do={
            :local jfCode [:pick $jfContents 0 $jfHash];
            :if ([:len $jfCode] > 0) do={
              :local jfSeen [:find $jfProtected ("|" . $jfCode . "|")];
              :if ([:typeof $jfSeen] != "num") do={
                :set jfProtected ($jfProtected . $jfCode . "|");
                :set jfProtCount ($jfProtCount + 1);
              };
            };
          };
        };
      } on-error={};
    };
  };
};

:local jfScanned 0;
:local jfMatched 0;
:local jfRemoved 0;
:local jfFailed 0;
:local jfCapSkipped 0;

:foreach jfId in=[/ip hotspot user find] do={
  :local jfName "";
  :local jfLim "";
  :local jfUp "";
  :local jfComment "";
  :local jfLimT 0;
  :local jfUpT 0;
  :local jfDisabled false;
  :local jfDynamic false;
  :do { :set jfName [/ip hotspot user get $jfId name] } on-error={};
  :do { :set jfLim [/ip hotspot user get $jfId limit-uptime] } on-error={};
  :do { :set jfUp [/ip hotspot user get $jfId uptime] } on-error={};
  :do { :set jfComment [/ip hotspot user get $jfId comment] } on-error={};
  :do { :set jfDisabled [/ip hotspot user get $jfId disabled] } on-error={};
  :do { :set jfDynamic [/ip hotspot user get $jfId dynamic] } on-error={};

  :if ([:len $jfName] > 0) do={
    :set jfScanned ($jfScanned + 1);
    :local jfEligible true;

    :if (($jfDisabled = true) or ($jfDynamic = true)) do={ :set jfEligible false };
    :if (($jfName = "default") or ([:pick $jfName 0 2] = "T-")) do={ :set jfEligible false };

    # Protect unused paid codes: OnLogin clears the comment at first login.
    :if ([:len $jfComment] > 0) do={ :set jfEligible false };

    # No remaining time: limit-uptime is set, and used uptime reached it.
    :if (([:len $jfLim] = 0) or ([:len $jfUp] = 0)) do={
      :set jfEligible false;
    } else={
      :do { :set jfLimT [:totime $jfLim] } on-error={ :set jfLimT 0 };
      :do { :set jfUpT [:totime $jfUp] } on-error={ :set jfUpT 0 };
      :if (($jfLimT <= 0) or ($jfUpT < $jfLimT)) do={ :set jfEligible false };
    };

    :if ($jfEligible) do={
      :if ([:len [/ip hotspot active find user=$jfName]] > 0) do={ :set jfEligible false };
    };
    :if ($jfEligible) do={
      :if ([:len [/system scheduler find name=$jfName]] > 0) do={ :set jfEligible false };
    };
    :if ($jfEligible) do={
      :local jfSeen [:find $jfProtected ("|" . $jfName . "|")];
      :if ([:typeof $jfSeen] = "num") do={ :set jfEligible false };
    };

    :if ($jfEligible) do={
      :set jfMatched ($jfMatched + 1);
      :if (!$APPLY) do={
        :put ("juanfi-clean candidate: " . $jfName . " used=" . $jfUp . " limit=" . $jfLim);
      } else={
        :if ($jfRemoved >= $MAX_DELETE) do={
          :set jfCapSkipped ($jfCapSkipped + 1);
          :log warning ("juanfi-clean: cap reached, skipped " . $jfName);
        } else={
          # Recheck right before delete, so a login or new sale is not lost.
          :local jfOk true;
          :if ([:len [/ip hotspot active find user=$jfName]] > 0) do={ :set jfOk false };
          :if ([:len [/system scheduler find name=$jfName]] > 0) do={ :set jfOk false };
          :do {
            :local jfCNow [/ip hotspot user get [find name=$jfName] comment];
            :if ([:len $jfCNow] > 0) do={ :set jfOk false };
          } on-error={ :set jfOk false };

          :if ($jfOk) do={
            :do {
              /ip hotspot user remove [find name=$jfName];
              :set jfRemoved ($jfRemoved + 1);
              :log info ("juanfi-clean: removed " . $jfName . " used=" . $jfUp . " limit=" . $jfLim);
            } on-error={
              :set jfFailed ($jfFailed + 1);
              :log warning ("juanfi-clean: remove failed " . $jfName);
            };
          } else={
            :log info ("juanfi-clean: skipped changed user " . $jfName);
          };
        };
      };
    };
  };
};

:put ("juanfi-clean: apply=" . $APPLY . " scanned=" . $jfScanned . \
  " matched=" . $jfMatched . " removed=" . $jfRemoved . \
  " failed=" . $jfFailed . " cap_skipped=" . $jfCapSkipped . \
  " protected_codes=" . $jfProtCount);
:log info ("juanfi-clean: done apply=" . $APPLY . " scanned=" . $jfScanned . \
  " matched=" . $jfMatched . " removed=" . $jfRemoved . \
  " failed=" . $jfFailed . " cap_skipped=" . $jfCapSkipped);
