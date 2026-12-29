:if ($cause="session timeout") do={
  :local jfNow [/system clock get time];
  :if ([:len [/system scheduler find name=$user]]>0) do={
    :do { /system scheduler set [find name=$user] interval=5s start-date=[/system clock get date] start-time=($jfNow + 5s) } on-error={ :log warning ("On-Logout(" . $user . "): scheduler timeout set failed") };
  };
}

:if (($cause="user request") or ($cause="user logout") or \
  ($cause="idle timeout") or ($cause="keepalive timeout") or \
  ($cause="idle-timeout") or ($cause="keepalive-timeout")) do={
  :local HSFilePath "";
  :foreach jfCand in={"flash/hotspot"; "hotspot"} do={
    :if ($HSFilePath = "") do={
      :if ([/file find name=($jfCand . "/login.html")] != "") do={ :set HSFilePath $jfCand };
    };
  };
  :if ($HSFilePath = "") do={ :set HSFilePath "hotspot" };

  # Freeze the time left while paused. Read the validity scheduler and turn
  # the time between now and its next-run into seconds. The scheduler is then
  # removed so the code cannot expire while it is paused.
  :local jfRem "none";
  :local jfFrozen false;
  :local jfReg [/system scheduler find name=$user];
  :local jfUntil "";
  :do {
    :if ([:len $jfReg]>0) do={
      :set jfUntil [/system scheduler get $jfReg next-run];
      :local jfMon "jan feb mar apr may jun jul aug sep oct nov dec";
      :local jfMLen "312831303130313130313031";
      :local jfNowD [/system clock get date];
      :local jfNowT [/system clock get time];
      :local jfNY 0; :local jfNM 0; :local jfNDay 0;
      :if ([:len $jfNowD]=10) do={
        :set jfNY [:tonum [:pick $jfNowD 0 4]];
        :set jfNM [:tonum [:pick $jfNowD 5 7]];
        :set jfNDay [:tonum [:pick $jfNowD 8 10]];
      } else={
        :set jfNM (([:find $jfMon [:pick $jfNowD 0 3]])/4 + 1);
        :set jfNDay [:tonum [:pick $jfNowD 4 6]];
        :if ([:len $jfNowD]>7) do={ :set jfNY [:tonum [:pick $jfNowD 7 11]] };
      };
      :local jfNe 0;
      :if ($jfNY>0) do={
        :local jfI 1;
        :set jfNe ((($jfNY-1)*365) + ((($jfNY-1)/4) - ((($jfNY-1)/100)) + ((($jfNY-1)/400))));
        :if (($jfNM>2) and ((((($jfNY/4)*4)=$jfNY) and (((($jfNY/100)*100)!=$jfNY) or ((($jfNY/400)*400)=$jfNY))))) do={ :set jfNe ($jfNe+1) };
        :while ($jfI<$jfNM) do={
          :set jfNe ($jfNe + [:tonum [:pick $jfMLen (($jfI-1)*2) (($jfI-1)*2+2)]]);
          :set jfI ($jfI+1);
        };
        :set jfNe ((($jfNe + $jfNDay - 1)*86400) + ([:tonum [:pick $jfNowT 0 2]]*3600) + ([:tonum [:pick $jfNowT 3 5]]*60) + [:tonum [:pick $jfNowT 6 8]]);
      };
      :local jfSp [:find $jfUntil " "];
      :if ($jfSp>0) do={
        :local jfUD [:pick $jfUntil 0 $jfSp];
        :local jfUT [:pick $jfUntil ($jfSp+1) [:len $jfUntil]];
        :local jfUY 0; :local jfUM 0; :local jfUDay 0;
        :if ([:len $jfUD]=10) do={
          :set jfUY [:tonum [:pick $jfUD 0 4]];
          :set jfUM [:tonum [:pick $jfUD 5 7]];
          :set jfUDay [:tonum [:pick $jfUD 8 10]];
        } else={
          :set jfUM (([:find $jfMon [:pick $jfUD 0 3]])/4 + 1);
          :set jfUDay [:tonum [:pick $jfUD 4 6]];
          :if ([:len $jfUD]>7) do={
            :set jfUY [:tonum [:pick $jfUD 7 11]];
          } else={
            :set jfUY $jfNY;
            :if (($jfUM<$jfNM) or (($jfUM=$jfNM) and ($jfUDay<$jfNDay))) do={ :set jfUY ($jfUY+1) };
          };
        };
        :local jfUe 0;
        :if ($jfUY>0) do={
          :local jfI 1;
          :set jfUe ((($jfUY-1)*365) + ((($jfUY-1)/4) - ((($jfUY-1)/100)) + ((($jfUY-1)/400))));
          :if (($jfUM>2) and ((((($jfUY/4)*4)=$jfUY) and (((($jfUY/100)*100)!=$jfUY) or ((($jfUY/400)*400)=$jfUY))))) do={ :set jfUe ($jfUe+1) };
          :while ($jfI<$jfUM) do={
            :set jfUe ($jfUe + [:tonum [:pick $jfMLen (($jfI-1)*2) (($jfI-1)*2+2)]]);
            :set jfI ($jfI+1);
          };
          :set jfUe ((($jfUe + $jfUDay - 1)*86400) + ([:tonum [:pick $jfUT 0 2]]*3600) + ([:tonum [:pick $jfUT 3 5]]*60) + [:tonum [:pick $jfUT 6 8]]);
        };
        :if (($jfUe>0) and ($jfNe>0)) do={
          :set jfRem ($jfUe - $jfNe);
          :if ($jfRem<0) do={ :set jfRem 0 };
          :do { /system scheduler remove $jfReg } on-error={};
          :if ([:len [/system scheduler find name=$user]]=0) do={ :set jfFrozen true };
        };
      };
    };
  } on-error={ :set jfFrozen false };
  :if ([:len $jfReg]=0) do={
    :set jfRem "none";
  } else={
    :if (!$jfFrozen) do={
      :if ($jfUntil!="") do={ :set jfRem $jfUntil } else={ :set jfRem "none" };
    };
  };
  :local jfMarker ($user . "#paused#" . $jfRem);
  :local jfMac "";
  :local mac $"mac-address";
  :for i from=0 to=([:len $mac] - 1) do={
    :local chr [:pick $mac $i]
    :if ($chr = ":") do={ :set $chr "" };
    :set jfMac ($jfMac . $chr);
  };
  :local jfFound false;
  :if ([:len $jfMac] > 0) do={
    :local jfMF ($HSFilePath . "/data/" . $jfMac . ".txt");
    :if ([:len [/file find name=$jfMF]]>0) do={
      :do {
        :local jfMC [/file get $jfMF contents];
        :if ([:find $jfMC ($user . "#")]=0) do={
          :if ($jfMC != $jfMarker) do={
            /file set $jfMF contents=$jfMarker;
          };
          :set jfFound true;
          :log debug ("On-Logout(" . $user . "): paused for=[" . $jfRem . "] file=[" . $jfMF . "]");
        };
      } on-error={ :log warning ("On-Logout(" . $user . "): pause marker failed [" . $jfMF . "]") };
    };
  };
  :if (!$jfFound) do={
    :foreach jfId in=[/file find name~("^" . $HSFilePath . "/data/")] do={
      :local jfNm "";
      :do { :set jfNm [/file get $jfId name] } on-error={};
      :if ($jfNm != "") do={
        :local jfOurs false;
        :local jfC "";
        :do {
          :set jfC [/file get $jfId contents];
          :if ([:find $jfC ($user . "#")]=0) do={ :set jfOurs true };
        } on-error={};
        :if ($jfOurs) do={
          :do {
            :if ($jfC != $jfMarker) do={
              /file set $jfNm contents=$jfMarker;
            };
            :set jfFound true;
            :log debug ("On-Logout(" . $user . "): paused for=[" . $jfRem . "] file=[" . $jfNm . "]");
          } on-error={ :log warning ("On-Logout(" . $user . "): pause marker failed [" . $jfNm . "]") };
        };
      };
    };
  };
  :if (!$jfFound) do={ :log warning ("On-Logout(" . $user . "): no session file to mark paused") };
  :if ($jfFound) do={
    :local jfPF ($HSFilePath . "/data/paused-" . $user . ".txt");
    :if ([:len [/file find name=$jfPF]]=0) do={
      :do { /file print file=$jfPF where name="dummyfile" } on-error={};
      :local jfPW 50;
      :while (($jfPW>0) and ([:len [/file find name=$jfPF]]=0)) do={ :set jfPW ($jfPW-1); :delay 200ms };
    };
    :local jfPFOld "";
    :do { :set jfPFOld [/file get $jfPF contents] } on-error={};
    :if ($jfPFOld != $jfMarker) do={
      :do {
        /file set $jfPF contents=$jfMarker;
        :log debug ("On-Logout(" . $user . "): pause index [" . $jfPF . "]");
      } on-error={ :log warning ("On-Logout(" . $user . "): pause index failed [" . $jfPF . "]") };
    };
  };
}
