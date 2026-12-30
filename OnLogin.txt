:local HSFilePath "";
:foreach jfCand in={"flash/hotspot"; "hotspot"} do={
  :if ($HSFilePath = "") do={
    :if ([/file find name=($jfCand . "/login.html")] != "") do={ :set HSFilePath $jfCand };
  };
};
:if ($HSFilePath = "") do={ :set HSFilePath "hotspot" };
:local aUsrNote [/ip hotspot user get $user comment];
:local jfNote $aUsrNote;
/ip hotspot user set [find name=$user] comment="";
:local aUsrNote [:toarray $aUsrNote];
:local iUsrTime 0;
:local iSaleAmt 0;
:local iExtCode 0;
:local iVdoName "";
:do {
  :set iUsrTime [:totime ($aUsrNote->0)];
  :set iSaleAmt [:tonum ($aUsrNote->1)];
  :set iExtCode ($aUsrNote->2);
  :set iVdoName ($aUsrNote->3);
} on-error={};
:local iTimeMin [/ip hotspot user get $user limit-uptime];
:local iUserReg [/system scheduler find name=$user];

:local jfMac "";
:local mac $"mac-address";
:for i from=0 to=([:len $mac] - 1) do={
  :local chr [:pick $mac $i]
  :if ($chr = ":") do={ :set $chr "" }
  :set jfMac ($jfMac . $chr)
}
:local jfFile ($HSFilePath . "/data/" . $jfMac . ".txt");
:local jfPFile ($HSFilePath . "/data/paused-" . $user . ".txt");
# Create the data folder and the target file when they are missing.
:local jfMakeFile do={
  :local jfTarget $1;
  :if ([/file find name=($HSFilePath . "/data")]="") do={
    :do { /file print file=($HSFilePath . "/data/.keep") where name="dummyfile" } on-error={};
    :local jfW 15;
    :while (($jfW>0) and ([/file find name=($HSFilePath . "/data/.keep")]="")) do={ :set jfW ($jfW-1); :delay 200ms };
    :do { /file remove ($HSFilePath . "/data/.keep") } on-error={};
  };
  :if ([:len [/file find name=$jfTarget]]=0) do={
    :do { /file print file=$jfTarget where name="dummyfile" } on-error={};
    :local jfF 50;
    :while (($jfF>0) and ([:len [/file find name=$jfTarget]]=0)) do={ :set jfF ($jfF-1); :delay 200ms };
  };
};
:local jfEvent ("/ip hotspot active remove [find user=$user];\r\n" . \
  "/ip hotspot cookie remove [find user=$user];\r\n" . \
  "/system scheduler remove [find name=$user];\r\n" . \
  ":do {/file remove \"$HSFilePath/data/$jfMac.txt\"} on-error={};\r\n" . \
  ":do {/file remove \"$HSFilePath/data/paused-$user.txt\"} on-error={};\r\n")

# Read this MAC's record once. The same text feeds the ownership check,
# the same-MAC pause check and the rewrite checks below.
:local jfFileTxt "";
:if ([:len [/file find name=$jfFile]]>0) do={
  :do { :set jfFileTxt [/file get $jfFile contents] } on-error={};
};
:local jfOwn false;
:if ([:find $jfFileTxt ($user . "#")]=0) do={ :set jfOwn true };

:local jfPaused false;
:local jfPausedUntil "";
:local jfPausedSecs -1;
:if ([:len [/file find name=$jfPFile]]>0) do={
  :do {
    :local jfPText [/file get $jfPFile contents];
    :local jfPre ($user . "#paused#");
    :if ([:find $jfPText $jfPre]=0) do={
      :set jfPaused true;
      :set jfPausedUntil [:pick $jfPText [:len $jfPre] [:len $jfPText]];
    };
  } on-error={};
};
:if ((!$jfPaused) and ([:len [/file find name=$jfFile]]>0)) do={
  :local jfPreMac ($user . "#paused#");
  :if ([:find $jfFileTxt $jfPreMac]=0) do={
    :set jfPaused true;
    :set jfPausedUntil [:pick $jfFileTxt [:len $jfPreMac] [:len $jfFileTxt]];
  };
};

# A paused code keeps its scheduler removed, so an extension (the EXTEND
# button logs out and back in) must resume the pause first. The sale branch
# only runs for a non-paused code, or for a legacy pause that kept a scheduler.
:local jfLogin "";
:if ((!$jfPaused) or ($iUserReg!="")) do={
:if (($iTimeMin>0) and ($iUsrTime>0) and (($iUserReg="") or ($iExtCode=1))) do={
  :if (($iUserReg!="") and ($iExtCode=1)) do={
    :local iTimeInt [/system scheduler get $user interval];
    :set iTimeInt ($iTimeInt+$iUsrTime);
    :local sdBeg [/system scheduler get $user start-date];
    :local stBeg [/system scheduler get $user start-time];
    /system scheduler set $user interval=$iTimeInt start-date=$sdBeg start-time=$stBeg;
  }
  :local iDateBeg [/system clock get date];
  :local iTimeBeg [/system clock get time];
  :if ($iUserReg="") do={
    :local iTimeInt $iUsrTime;
    :do { /system scheduler add name="$user" interval=$iTimeInt \
      start-date=$iDateBeg start-time=$iTimeBeg disable=no \
      policy=ftp,read,write on-event=$jfEvent
    } on-error={
      /ip hotspot user set [find name=$user] comment=$jfNote;
      log error "( $user ) /system scheduler add => ERROR ADD!, sale comment restored"
    };
    :local x 10;:while (($x>0) and ([/system scheduler find name="$user"]="")) do={:set x ($x-1);:delay 200ms};
  };
  :set iUserReg [/system scheduler find name=$user];
  :if ($iUserReg!="") do={
    :local iValidUntil [/system scheduler get $iUserReg next-run];
    $jfMakeFile $jfFile;
    :local jfNew ($user . "#" . $iValidUntil);
    :if ($jfFileTxt != $jfNew) do={
      :do { /file set "$jfFile" contents=$jfNew } on-error={ :log warning ("On-Login(" . $user . "): session file write failed") };
    };
    :set jfLogin ok;
    :log debug ("On-Login(" . $user . "): mac=[" . $jfMac . "] time=[" . $iTimeMin . "] usr=[" . $iUsrTime . "] valid=[" . $iValidUntil . "]");
  }
};
};

:if ($jfLogin != "ok") do={
  :if ($jfPaused) do={
    :set jfOwn true;
    $jfMakeFile $jfFile;
    :if (([:len $jfPausedUntil]>0) and ([:len $jfPausedUntil]<=8) and ([:find "0123456789" [:pick $jfPausedUntil 0 1]]>=0)) do={
      :do { :set jfPausedSecs [:tonum $jfPausedUntil] } on-error={ :set jfPausedSecs -1 };
    };
    :if ($jfPausedSecs>=0) do={
      # Frozen pause marker (seconds left). OnLogout removed the scheduler, so
      # rebuild it for that time starting now. The paused time is kept.
      :if ([/system scheduler find name=$user]!="") do={
        :do { /system scheduler remove [find name=$user] } on-error={};
      };
      :if ($jfPausedSecs<1) do={ :set jfPausedSecs 1 };
      :local jfNowD [/system clock get date];
      :local jfNowT [/system clock get time];
      :do {
        /system scheduler add name="$user" interval=($jfPausedSecs . "s") start-date=$jfNowD start-time=$jfNowT \
          disable=no policy=ftp,read,write on-event=$jfEvent
      } on-error={ :log warning ("On-Login(" . $user . "): paused scheduler rebuild failed") };
      :local jfW 10;
      :while (($jfW>0) and ([/system scheduler find name=$user]="")) do={ :set jfW ($jfW-1); :delay 200ms };
      # An extension purchase logs out (which pauses) and logs back in with
      # an extension sale comment. Add that bought time to the paused time.
      :if (($iExtCode=1) and ($iUsrTime>0)) do={
        :do {
          :local jfExtCur [/system scheduler get $user interval];
          /system scheduler set $user interval=($jfExtCur + $iUsrTime);
          :log debug ("On-Login(" . $user . "): paused session extended by [" . $iUsrTime . "]");
        } on-error={ :log warning ("On-Login(" . $user . "): paused extension apply failed") };
      };
    } else={
      :if ([/system scheduler find name=$user]="") do={
        :if (($jfPausedUntil!="none") and ([:len $jfPausedUntil]>8)) do={
          :local jfSp [:find $jfPausedUntil " "];
          :if ($jfSp>0) do={
            :local jfD [:pick $jfPausedUntil 0 $jfSp];
            :local jfT [:pick $jfPausedUntil ($jfSp+1) [:len $jfPausedUntil]];
            :if ([:len $jfD]<8) do={
              :local jfNow [/system clock get date];
              :local jfY [:pick $jfNow 0 4];
              :if ([:len $jfNow]>10) do={ :set jfY [:pick $jfNow 7 11] };
              :local jfOrd "jan feb mar apr may jun jul aug sep oct nov dec";
              :local jfPosD [:find $jfOrd [:pick $jfD 0 3]];
              :local jfPosN [:find $jfOrd [:pick $jfNow 0 3]];
              :if (($jfPosD<$jfPosN) and ((((44-$jfPosN)/4)+($jfPosD/4))<=3)) do={ :set jfY ([:tonum $jfY]+1) };
              :set jfD ($jfD . "/" . $jfY);
            };
            :do {
              /system scheduler add name="$user" start-date=$jfD start-time=$jfT \
                disable=no policy=ftp,read,write on-event=$jfEvent
            } on-error={ :log warning ("On-Login(" . $user . "): paused scheduler rebuild failed") };
          };
        };
      };
    };
    :if ([/system scheduler find name=$user]!="") do={
      :local jfEvCur "";
      :do { :set jfEvCur [/system scheduler get [find name=$user] on-event] } on-error={ :set jfEvCur "" };
      :if ($jfEvCur != $jfEvent) do={
        :do { /system scheduler set [find name=$user] on-event=$jfEvent } on-error={ :log warning ("On-Login(" . $user . "): paused scheduler event refresh failed") };
      };
      :local jfPRNew ($user . "#" . [/system scheduler get $user next-run]);
      :if ($jfFileTxt != $jfPRNew) do={
        :do { /file set "$jfFile" contents=$jfPRNew } on-error={ :log warning ("On-Login(" . $user . "): paused record rewrite failed") };
      };
      :log debug ("On-Login(" . $user . "): resumed paused session");
    } else={
      :if ($jfPausedSecs<0) do={
        :if ($jfFileTxt != ($user . "#none")) do={
          :do { /file set "$jfFile" contents=($user . "#none") } on-error={ :log warning ("On-Login(" . $user . "): paused record rewrite failed") };
        };
        :log debug ("On-Login(" . $user . "): resumed paused session [none]");
      };
    };
    # Resume cleanup: remove old records for this code on other MACs.
    :foreach jfId in=[/file find name~("^" . $HSFilePath . "/data/")] do={
      :do {
        :local jfNm [/file get $jfId name];
        :if (($jfNm != $jfFile) and ($jfNm != $jfPFile)) do={
          :local jfOther [/file get $jfId contents];
          :if ([:find $jfOther ($user . "#")]=0) do={
            :do { /file remove $jfNm; :log debug ("On-Login(" . $user . "): removed stale record [" . $jfNm . "]") } on-error={};
          };
        };
      } on-error={};
    };
    :do { /file remove $jfPFile } on-error={};
  };
};

:if (($jfLogin != "ok") and ([/system scheduler find name=$user]!="")) do={
  :if (!$jfOwn) do={
    $jfMakeFile $jfFile;
    :do { /file set "$jfFile" contents=("$user#" . [/system scheduler get $user next-run]) } on-error={ :log warning ("On-Login(" . $user . "): session file rebuild failed") };
    :if ([:len [/file find name=$jfFile]]>0) do={ :log debug ("On-Login(" . $user . "): rebuilt session file [" . $jfFile . "]") };
  }
}

:if (($jfLogin != "ok") and ([/system scheduler find name=$user]="") and ([:len [/file find name=$jfFile]]>0) and (!$jfPaused)) do={
  :do {
    :local jfRecTxt $jfFileTxt;
    :local jfH [:find $jfRecTxt "#"];
    :local jfU [:pick $jfRecTxt 0 $jfH];
    :local jfV [:pick $jfRecTxt ($jfH+1) [:len $jfRecTxt]];
    :if (($jfU=$user) and ($jfV!="none") and ([:len $jfV]>8)) do={
      :local jfSp [:find $jfV " "];
      :local jfD [:pick $jfV 0 $jfSp];
      :local jfT [:pick $jfV ($jfSp+1) [:len $jfV]];
      :if ([:len $jfD]<8) do={
        :local jfNow [/system clock get date];
        :local jfY [:pick $jfNow 0 4];
        :if ([:len $jfNow]>10) do={ :set jfY [:pick $jfNow 7 11] };
        :local jfOrd "jan feb mar apr may jun jul aug sep oct nov dec";
        :local jfPosD [:find $jfOrd [:pick $jfD 0 3]];
        :local jfPosN [:find $jfOrd [:pick $jfNow 0 3]];
        :if (($jfPosD<$jfPosN) and ((((44-$jfPosN)/4)+($jfPosD/4))<=3)) do={ :set jfY ([:tonum $jfY]+1) };
        :set jfD ($jfD . "/" . $jfY);
      }
      /system scheduler add name="$user" start-date=$jfD start-time=$jfT \
        disable=no policy=ftp,read,write on-event=$jfEvent
      :log debug ("On-Login(" . $user . "): rebuilt scheduler from [" . $jfFile . "] until=[" . $jfD . " " . $jfT . "]")
    }
  } on-error={ :log warning ("On-Login(" . $user . "): scheduler rebuild from [" . $jfFile . "] failed") }
}

:if (($jfLogin != "ok") and ([/system scheduler find name=$user]="") and (!$jfOwn)) do={
  $jfMakeFile $jfFile;
  :if ($jfFileTxt != ($user . "#none")) do={
    /file set "$jfFile" contents=($user . "#none");
  };
  :log debug ("On-Login(" . $user . "): no-scheduler session file [" . $jfFile . "] valid=[none]");
}
