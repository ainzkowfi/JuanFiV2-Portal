# JuanFiV2 Portal stable build - example router setup.
# Based on a working RB750r2 (RouterOS 6.49) hotspot and portal build.
# Import on a router with the portal files already in flash/hotspot:
#   /import haplite.rsc
# Edit the placeholders marked EDIT before you use it:
#   - PPPoE user and password (the client is disabled in this file)
#   - the vendo address 10.0.0.254 if your vendo uses another address
# The on-login and on-logout scripts match OnLogin.txt and OnLogout.txt.
# Vouchers, device MAC addresses, serial numbers and secrets are removed.
/interface bridge
add name="bridge1 HS"
/interface ethernet
set [ find default-name=ether1 ] name=ether1ISP
set [ find default-name=ether2 ] name=ether2AP
set [ find default-name=ether3 ] name=ether3AP
set [ find default-name=ether4 ] name=ether4AP
/interface pppoe-client
# EDIT: set disabled=no, user and password for your ISP.
add add-default-route=yes disabled=yes interface=ether1ISP name=pppoe-out1 \
    password="ISP-PASSWORD" use-peer-dns=yes user="ISP-USER"
/interface list
add name=WAN
add name=LAN
/ip hotspot profile
set [ find default=yes ] login-by=http-chap,http-pap
add hotspot-address=10.0.0.1 html-directory=flash/hotspot login-by=\
    http-chap,http-pap name=hsprof1
/ip pool
add name=HOTSPOT ranges=10.0.0.2-10.0.0.253
add name=LAN ranges=192.168.7.2-192.168.7.254
/ip dhcp-server
add address-pool=LAN disabled=no interface=ether5 name=dhcp2
add address-pool=HOTSPOT disabled=no interface="bridge1 HS" lease-time=1h \
    name=dhcp1
/ip hotspot
add address-pool=HOTSPOT disabled=no interface="bridge1 HS" name=hotspot1 \
    profile=hsprof1
/ip hotspot user profile
set [ find default=yes ] address-pool=HOTSPOT keepalive-timeout=30s \
    idle-timeout=none mac-cookie-timeout=4w2d status-autorefresh=1m \
    on-login=":local HSFilePath \"\";\
    \
:foreach jfCand in={\"flash/hotspot\"; \"hotspot\"} do={\
    \
  :if (\$HSFilePath = \"\") do={\
    \
    :if ([/file find name=(\$jfCand . \"/login.html\")] != \"\")\
     do={ :set HSFilePath \$jfCand };\
    \
  };\
    \
};\
    \
:if (\$HSFilePath = \"\") do={ :set HSFilePath \"hotspot\" };\
    \
:local aUsrNote [/ip hotspot user get \$user comment];\
    \
:local jfNote \$aUsrNote;\
    \
/ip hotspot user set [find name=\$user] comment=\"\";\
    \
:local aUsrNote [:toarray \$aUsrNote];\
    \
:local iUsrTime 0;\
    \
:local iSaleAmt 0;\
    \
:local iExtCode 0;\
    \
:local iVdoName \"\";\
    \
:do {\
    \
  :set iUsrTime [:totime (\$aUsrNote->0)];\
    \
  :set iSaleAmt [:tonum (\$aUsrNote->1)];\
    \
  :set iExtCode (\$aUsrNote->2);\
    \
  :set iVdoName (\$aUsrNote->3);\
    \
} on-error={};\
    \
:local iTimeMin [/ip hotspot user get \$user limit-uptime];\
    \
:local iUserReg [/system scheduler find name=\$user];\
    \
\
    \
:local jfMac \"\";\
    \
:local mac \$\"mac-address\";\
    \
:for i from=0 to=([:len \$mac] - 1) do={\
    \
  :local chr [:pick \$mac \$i]\
    \
  :if (\$chr = \":\") do={ :set \$chr \"\" }\
    \
  :set jfMac (\$jfMac . \$chr)\
    \
}\
    \
:local jfFile (\$HSFilePath . \"/data/\" . \$jfMac . \".txt\");\
    \
:local jfPFile (\$HSFilePath . \"/data/paused-\" . \$user . \".t\
    xt\");\
    \
# Create the data folder and the target file when they are missi\
    ng.\
    \
:local jfMakeFile do={\
    \
  :local jfTarget \$1;\
    \
  :local jfBase \$2;\
    \
  :if ([/file find name=(\$jfBase . \"/data\")]=\"\") do={\
    \
    :do { /file print file=(\$jfBase . \"/data/.keep\") wher\
    e name=\"dummyfile\" } on-error={};\
    \
    :local jfW 15;\
    \
    :while ((\$jfW>0) and ([/file find name=(\$jfBase . \"/d\
    ata/.keep\")]=\"\")) do={ :set jfW (\$jfW-1); :delay 200ms }\
    ;\
    \
    :do { /file remove (\$jfBase . \"/data/.keep\") } on-err\
    or={};\
    \
  };\
    \
  :if ([:len [/file find name=\$jfTarget]]=0) do={\
    \
    :do { /file print file=\$jfTarget where name=\"dummyfile\" }\
     on-error={};\
    \
    :local jfF 50;\
    \
    :while ((\$jfF>0) and ([:len [/file find name=\$jfTarget]]=0\
    )) do={ :set jfF (\$jfF-1); :delay 200ms };\
    \
  };\
    \
};\
    \
:local jfEvent (\"/ip hotspot active remove [find user=\$user];\\r\
    \\n\" . \\\
    \
  \"/ip hotspot cookie remove [find user=\$user];\\r\\n\" . \\\
    \
  \"/system scheduler remove [find name=\$user];\\r\\n\" . \\\
    \
  \":do {/file remove \\\"\$HSFilePath/data/\$jfMac.txt\\\"} on-\
    error={};\\r\\n\" . \\\
    \
  \":do {/file remove \\\"\$HSFilePath/data/paused-\$user.txt\\\"\
    } on-error={};\\r\\n\")\
    \
\
    \
# Read this MAC's record once. The same text feeds the ownership\
     check,\
    \
# the same-MAC pause check and the rewrite checks below.\
    \
:local jfFileTxt \"\";\
    \
:if ([:len [/file find name=\$jfFile]]>0) do={\
    \
  :do { :set jfFileTxt [/file get \$jfFile contents] } on-error=\
    {};\
    \
};\
    \
:local jfOwn false;\
    \
:if ([:find \$jfFileTxt (\$user . \"#\")]=0) do={ :set jfOwn tru\
    e };\
    \
\
    \
:local jfPaused false;\
    \
:local jfPausedUntil \"\";\
    \
:local jfPausedSecs -1;\
    \
:if ([:len [/file find name=\$jfPFile]]>0) do={\
    \
  :do {\
    \
    :local jfPText [/file get \$jfPFile contents];\
    \
    :local jfPre (\$user . \"#paused#\");\
    \
    :if ([:find \$jfPText \$jfPre]=0) do={\
    \
      :set jfPaused true;\
    \
      :set jfPausedUntil [:pick \$jfPText [:len \$jfPre] [:len \$\
    jfPText]];\
    \
    };\
    \
  } on-error={};\
    \
};\
    \
:if ((!\$jfPaused) and ([:len [/file find name=\$jfFile]]>0)) do\
    ={\
    \
  :local jfPreMac (\$user . \"#paused#\");\
    \
  :if ([:find \$jfFileTxt \$jfPreMac]=0) do={\
    \
    :set jfPaused true;\
    \
    :set jfPausedUntil [:pick \$jfFileTxt [:len \$jfPreMac] [:le\
    n \$jfFileTxt]];\
    \
  };\
    \
};\
    \
\
    \
# A paused code keeps its scheduler removed, so an extension (th\
    e EXTEND\
    \
# button logs out and back in) must resume the pause first. The \
    sale branch\
    \
# only runs for a non-paused code, or for a legacy pause that ke\
    pt a scheduler.\
    \
:local jfLogin \"\";\
    \
:if ((!\$jfPaused) or (\$iUserReg!=\"\")) do={\
    \
:if ((\$iTimeMin>0) and (\$iUsrTime>0) and ((\$iUserReg=\"\") or\
     (\$iExtCode=1))) do={\
    \
  :if ((\$iUserReg!=\"\") and (\$iExtCode=1)) do={\
    \
    :local iTimeInt [/system scheduler get \$user interval];\
    \
    :set iTimeInt (\$iTimeInt+\$iUsrTime);\
    \
    :local sdBeg [/system scheduler get \$user start-date];\
    \
    :local stBeg [/system scheduler get \$user start-time];\
    \
    /system scheduler set \$user interval=\$iTimeInt start-date=\
    \$sdBeg start-time=\$stBeg;\
    \
  }\
    \
  :local iDateBeg [/system clock get date];\
    \
  :local iTimeBeg [/system clock get time];\
    \
  :if (\$iUserReg=\"\") do={\
    \
    :local iTimeInt \$iUsrTime;\
    \
    :do { /system scheduler add name=\"\$user\" interval=\$iTime\
    Int \\\
    \
      start-date=\$iDateBeg start-time=\$iTimeBeg disable=no \\\
    \
      policy=ftp,read,write on-event=\$jfEvent\
    \
    } on-error={\
    \
      /ip hotspot user set [find name=\$user] comment=\$jfNote;\
    \
      log error \"( \$user ) /system scheduler add => ERROR ADD!\
    , sale comment restored\"\
    \
    };\
    \
    :local x 10;:while ((\$x>0) and ([/system scheduler find nam\
    e=\"\$user\"]=\"\")) do={:set x (\$x-1);:delay 200ms};\
    \
  };\
    \
  :set iUserReg [/system scheduler find name=\$user];\
    \
  :if (\$iUserReg!=\"\") do={\
    \
    :local iValidUntil [/system scheduler get \$iUserReg next-ru\
    n];\
    \
    \$jfMakeFile \$jfFile \$HSFilePath;\
    \
    :local jfNew (\$user . \"#\" . \$iValidUntil);\
    \
    :if (\$jfFileTxt != \$jfNew) do={\
    \
      :do { /file set \"\$jfFile\" contents=\$jfNew } on-error={\
     :log warning (\"On-Login(\" . \$user . \"): session file wr\
    ite failed\") };\
    \
    };\
    \
    :set jfLogin ok;\
    \
    :log debug (\"On-Login(\" . \$user . \"): mac=[\" . \$jfMac \
    . \"] time=[\" . \$iTimeMin . \"] usr=[\" . \$iUsrTime . \"]\
     valid=[\" . \$iValidUntil . \"]\");\
    \
  }\
    \
};\
    \
};\
    \
\
    \
:if (\$jfLogin != \"ok\") do={\
    \
  :if (\$jfPaused) do={\
    \
    :set jfOwn true;\
    \
    \$jfMakeFile \$jfFile \$HSFilePath;\
    \
    :if (([:len \$jfPausedUntil]>0) and ([:len \$jfPausedUntil]<\
    =8) and ([:find \"0123456789\" [:pick \$jfPausedUntil 0 1]]>\
    =0)) do={\
    \
      :do { :set jfPausedSecs [:tonum \$jfPausedUntil] } on-erro\
    r={ :set jfPausedSecs -1 };\
    \
    };\
    \
    :if (\$jfPausedSecs>=0) do={\
    \
      # Frozen pause marker (seconds left). OnLogout removed the\
     scheduler, so\
    \
      # rebuild it for that time starting now. The paused time i\
    s kept.\
    \
      :if ([/system scheduler find name=\$user]!=\"\") do={\
    \
        :do { /system scheduler remove [find name=\$user] } on-e\
    rror={};\
    \
      };\
    \
      :if (\$jfPausedSecs<1) do={ :set jfPausedSecs 1 };\
    \
      :local jfNowD [/system clock get date];\
    \
      :local jfNowT [/system clock get time];\
    \
      :do {\
    \
        /system scheduler add name=\"\$user\" interval=(\$jfPaus\
    edSecs . \"s\") start-date=\$jfNowD start-time=\$jfNowT \\\
    \
          disable=no policy=ftp,read,write on-event=\$jfEvent\
    \
      } on-error={ :log warning (\"On-Login(\" . \$user . \"): p\
    aused scheduler rebuild failed\") };\
    \
      :local jfW 10;\
    \
      :while ((\$jfW>0) and ([/system scheduler find name=\$user\
    ]=\"\")) do={ :set jfW (\$jfW-1); :delay 200ms };\
    \
      # An extension purchase logs out (which pauses) and logs b\
    ack in with\
    \
      # an extension sale comment. Add that bought time to the p\
    aused time.\
    \
      :if ((\$iExtCode=1) and (\$iUsrTime>0)) do={\
    \
        :do {\
    \
          :local jfExtCur [/system scheduler get \$user interval\
    ];\
    \
          /system scheduler set \$user interval=(\$jfExtCur + \$\
    iUsrTime);\
    \
          :log debug (\"On-Login(\" . \$user . \"): paused sessi\
    on extended by [\" . \$iUsrTime . \"]\");\
    \
        } on-error={ :log warning (\"On-Login(\" . \$user . \"):\
     paused extension apply failed\") };\
    \
      };\
    \
    } else={\
    \
      :if ([/system scheduler find name=\$user]=\"\") do={\
    \
        :if ((\$jfPausedUntil!=\"none\") and ([:len \$jfPausedUn\
    til]>8)) do={\
    \
          :local jfSp [:find \$jfPausedUntil \" \"];\
    \
          :if (\$jfSp>0) do={\
    \
            :local jfD [:pick \$jfPausedUntil 0 \$jfSp];\
    \
            :local jfT [:pick \$jfPausedUntil (\$jfSp+1) [:len \$\
    jfPausedUntil]];\
    \
            :if ([:len \$jfD]<8) do={\
    \
              :local jfNow [/system clock get date];\
    \
              :local jfY [:pick \$jfNow 0 4];\
    \
              :if ([:len \$jfNow]>10) do={ :set jfY [:pick \$jfN\
    ow 7 11] };\
    \
              :local jfOrd \"jan feb mar apr may jun jul aug sep\
     oct nov dec\";\
    \
              :local jfPosD [:find \$jfOrd [:pick \$jfD 0 3]];\
    \
              :local jfPosN [:find \$jfOrd [:pick \$jfNow 0 3]];\
    \
              :if ((\$jfPosD<\$jfPosN) and ((((44-\$jfPosN)/4)+(\
    \$jfPosD/4))<=3)) do={ :set jfY ([:tonum \$jfY]+1) };\
    \
              :set jfD (\$jfD . \"/\" . \$jfY);\
    \
            };\
    \
            :do {\
    \
              /system scheduler add name=\"\$user\" start-date=\$\
    jfD start-time=\$jfT \\\
    \
                disable=no policy=ftp,read,write on-event=\$jfEv\
    ent\
    \
            } on-error={ :log warning (\"On-Login(\" . \$user . \
    \"): paused scheduler rebuild failed\") };\
    \
          };\
    \
        };\
    \
      };\
    \
    };\
    \
    :if ([/system scheduler find name=\$user]!=\"\") do={\
    \
      :local jfEvCur \"\";\
    \
      :do { :set jfEvCur [/system scheduler get [find name=\$use\
    r] on-event] } on-error={ :set jfEvCur \"\" };\
    \
      :if (\$jfEvCur != \$jfEvent) do={\
    \
        :do { /system scheduler set [find name=\$user] on-event=\
    \$jfEvent } on-error={ :log warning (\"On-Login(\" . \$user \
    . \"): paused scheduler event refresh failed\") };\
    \
      };\
    \
      :local jfPRNew (\$user . \"#\" . [/system scheduler get \$\
    user next-run]);\
    \
      :if (\$jfFileTxt != \$jfPRNew) do={\
    \
        :do { /file set \"\$jfFile\" contents=\$jfPRNew } on-err\
    or={ :log warning (\"On-Login(\" . \$user . \"): paused reco\
    rd rewrite failed\") };\
    \
      };\
    \
      :log debug (\"On-Login(\" . \$user . \"): resumed paused s\
    ession\");\
    \
    } else={\
    \
      :if (\$jfPausedSecs<0) do={\
    \
        :if (\$jfFileTxt != (\$user . \"#none\")) do={\
    \
          :do { /file set \"\$jfFile\" contents=(\$user . \"#non\
    e\") } on-error={ :log warning (\"On-Login(\" . \$user . \")\
    : paused record rewrite failed\") };\
    \
        };\
    \
        :log debug (\"On-Login(\" . \$user . \"): resumed paused\
     session [none]\");\
    \
      };\
    \
    };\
    \
    # Resume cleanup: remove old records for this code on other \
    MACs.\
    \
    :foreach jfId in=[/file find name~(\"^\" . \$HSFilePath . \"\
    /data/\")] do={\
    \
      :do {\
    \
        :local jfNm [/file get \$jfId name];\
    \
        :if ((\$jfNm != \$jfFile) and (\$jfNm != \$jfPFile)) do=\
    {\
    \
          :local jfOther [/file get \$jfId contents];\
    \
          :if ([:find \$jfOther (\$user . \"#\")]=0) do={\
    \
            :do { /file remove \$jfNm; :log debug (\"On-Login(\"\
     . \$user . \"): removed stale record [\" . \$jfNm . \"]\") \
    } on-error={};\
    \
          };\
    \
        };\
    \
      } on-error={};\
    \
    };\
    \
    :do { /file remove \$jfPFile } on-error={};\
    \
  };\
    \
};\
    \
\
    \
:if ((\$jfLogin != \"ok\") and ([/system scheduler find name=\$u\
    ser]!=\"\")) do={\
    \
  :if (!\$jfOwn) do={\
    \
    \$jfMakeFile \$jfFile \$HSFilePath;\
    \
    :do { /file set \"\$jfFile\" contents=(\"\$user#\" . [/syste\
    m scheduler get \$user next-run]) } on-error={ :log warning \
    (\"On-Login(\" . \$user . \"): session file rebuild failed\"\
    ) };\
    \
    :if ([:len [/file find name=\$jfFile]]>0) do={ :log debug (\"\
    On-Login(\" . \$user . \"): rebuilt session file [\" . \$jfF\
    ile . \"]\") };\
    \
  }\
    \
}\
    \
\
    \
:if ((\$jfLogin != \"ok\") and ([/system scheduler find name=\$u\
    ser]=\"\") and ([:len [/file find name=\$jfFile]]>0) and (!\$\
    jfPaused)) do={\
    \
  :do {\
    \
    :local jfRecTxt \$jfFileTxt;\
    \
    :local jfH [:find \$jfRecTxt \"#\"];\
    \
    :local jfU [:pick \$jfRecTxt 0 \$jfH];\
    \
    :local jfV [:pick \$jfRecTxt (\$jfH+1) [:len \$jfRecTxt]];\
    \
    :if ((\$jfU=\$user) and (\$jfV!=\"none\") and ([:len \$jfV]>\
    8)) do={\
    \
      :local jfSp [:find \$jfV \" \"];\
    \
      :local jfD [:pick \$jfV 0 \$jfSp];\
    \
      :local jfT [:pick \$jfV (\$jfSp+1) [:len \$jfV]];\
    \
      :if ([:len \$jfD]<8) do={\
    \
        :local jfNow [/system clock get date];\
    \
        :local jfY [:pick \$jfNow 0 4];\
    \
        :if ([:len \$jfNow]>10) do={ :set jfY [:pick \$jfNow 7 1\
    1] };\
    \
        :local jfOrd \"jan feb mar apr may jun jul aug sep oct n\
    ov dec\";\
    \
        :local jfPosD [:find \$jfOrd [:pick \$jfD 0 3]];\
    \
        :local jfPosN [:find \$jfOrd [:pick \$jfNow 0 3]];\
    \
        :if ((\$jfPosD<\$jfPosN) and ((((44-\$jfPosN)/4)+(\$jfPo\
    sD/4))<=3)) do={ :set jfY ([:tonum \$jfY]+1) };\
    \
        :set jfD (\$jfD . \"/\" . \$jfY);\
    \
      }\
    \
      /system scheduler add name=\"\$user\" start-date=\$jfD sta\
    rt-time=\$jfT \\\
    \
        disable=no policy=ftp,read,write on-event=\$jfEvent\
    \
      :log debug (\"On-Login(\" . \$user . \"): rebuilt schedule\
    r from [\" . \$jfFile . \"] until=[\" . \$jfD . \" \" . \$jf\
    T . \"]\")\
    \
    }\
    \
  } on-error={ :log warning (\"On-Login(\" . \$user . \"): sched\
    uler rebuild from [\" . \$jfFile . \"] failed\") }\
    \
}\
    \
\
    \
:if ((\$jfLogin != \"ok\") and ([/system scheduler find name=\$u\
    ser]=\"\") and (!\$jfOwn)) do={\
    \
  \$jfMakeFile \$jfFile \$HSFilePath;\
    \
  :if (\$jfFileTxt != (\$user . \"#none\")) do={\
    \
    /file set \"\$jfFile\" contents=(\$user . \"#none\");\
    \
  };\
    \
  :log debug (\"On-Login(\" . \$user . \"): no-scheduler session\
     file [\" . \$jfFile . \"] valid=[none]\");\
    \
}\
    \
" on-logout=":if (\$cause=\"session timeout\") do={\
    \
  :local jfNow [/system clock get time];\
    \
  :if ([:len [/system scheduler find name=\$user]]>0) do={\
    \
    :do { /system scheduler set [find name=\$user] interval=5s s\
    tart-date=[/system clock get date] start-time=(\$jfNow + 5s)\
     } on-error={ :log warning (\"On-Logout(\" . \$user . \"): s\
    cheduler timeout set failed\") };\
    \
  };\
    \
}\
    \
\
    \
:if ((\$cause=\"user request\") or (\$cause=\"user logout\") or \
    \\\
    \
  (\$cause=\"idle timeout\") or (\$cause=\"keepalive timeout\") \
    or \\\
    \
  (\$cause=\"idle-timeout\") or (\$cause=\"keepalive-timeout\"))\
     do={\
    \
  :local HSFilePath \"\";\
    \
  :foreach jfCand in={\"flash/hotspot\"; \"hotspot\"} do={\
    \
    :if (\$HSFilePath = \"\") do={\
    \
      :if ([/file find name=(\$jfCand . \"/login.html\")] != \"\"\
    ) do={ :set HSFilePath \$jfCand };\
    \
    };\
    \
  };\
    \
  :if (\$HSFilePath = \"\") do={ :set HSFilePath \"hotspot\" };\
    \
\
    \
  # Freeze the time left while paused. Read the validity schedul\
    er and turn\
    \
  # the time between now and its next-run into seconds. The sche\
    duler is then\
    \
  # removed so the code cannot expire while it is paused.\
    \
  :local jfRem \"none\";\
    \
  :local jfFrozen false;\
    \
  :local jfReg [/system scheduler find name=\$user];\
    \
  :local jfUntil \"\";\
    \
  :do {\
    \
    :if ([:len \$jfReg]>0) do={\
    \
      :set jfUntil [/system scheduler get \$jfReg next-run];\
    \
      :local jfMon \"jan feb mar apr may jun jul aug sep oct nov\
     dec\";\
    \
      :local jfMLen \"312831303130313130313031\";\
    \
      :local jfNowD [/system clock get date];\
    \
      :local jfNowT [/system clock get time];\
    \
      :local jfNY 0; :local jfNM 0; :local jfNDay 0;\
    \
      :if ([:len \$jfNowD]=10) do={\
    \
        :set jfNY [:tonum [:pick \$jfNowD 0 4]];\
    \
        :set jfNM [:tonum [:pick \$jfNowD 5 7]];\
    \
        :set jfNDay [:tonum [:pick \$jfNowD 8 10]];\
    \
      } else={\
    \
        :set jfNM (([:find \$jfMon [:pick \$jfNowD 0 3]])/4 + 1)\
    ;\
    \
        :set jfNDay [:tonum [:pick \$jfNowD 4 6]];\
    \
        :if ([:len \$jfNowD]>7) do={ :set jfNY [:tonum [:pick \$\
    jfNowD 7 11]] };\
    \
      };\
    \
      :local jfNe 0;\
    \
      :if (\$jfNY>0) do={\
    \
        :local jfI 1;\
    \
        :set jfNe (((\$jfNY-1)*365) + (((\$jfNY-1)/4) - (((\$jfN\
    Y-1)/100)) + (((\$jfNY-1)/400))));\
    \
        :if ((\$jfNM>2) and (((((\$jfNY/4)*4)=\$jfNY) and ((((\$\
    jfNY/100)*100)!=\$jfNY) or (((\$jfNY/400)*400)=\$jfNY))))) d\
    o={ :set jfNe (\$jfNe+1) };\
    \
        :while (\$jfI<\$jfNM) do={\
    \
          :set jfNe (\$jfNe + [:tonum [:pick \$jfMLen ((\$jfI-1)\
    *2) ((\$jfI-1)*2+2)]]);\
    \
          :set jfI (\$jfI+1);\
    \
        };\
    \
        :set jfNe (((\$jfNe + \$jfNDay - 1)*86400) + ([:tonum [:\
    pick \$jfNowT 0 2]]*3600) + ([:tonum [:pick \$jfNowT 3 5]]*6\
    0) + [:tonum [:pick \$jfNowT 6 8]]);\
    \
      };\
    \
      :local jfSp [:find \$jfUntil \" \"];\
    \
      :if (\$jfSp>0) do={\
    \
        :local jfUD [:pick \$jfUntil 0 \$jfSp];\
    \
        :local jfUT [:pick \$jfUntil (\$jfSp+1) [:len \$jfUntil]\
    ];\
    \
        :local jfUY 0; :local jfUM 0; :local jfUDay 0;\
    \
        :if ([:len \$jfUD]=10) do={\
    \
          :set jfUY [:tonum [:pick \$jfUD 0 4]];\
    \
          :set jfUM [:tonum [:pick \$jfUD 5 7]];\
    \
          :set jfUDay [:tonum [:pick \$jfUD 8 10]];\
    \
        } else={\
    \
          :set jfUM (([:find \$jfMon [:pick \$jfUD 0 3]])/4 + 1)\
    ;\
    \
          :set jfUDay [:tonum [:pick \$jfUD 4 6]];\
    \
          :if ([:len \$jfUD]>7) do={\
    \
            :set jfUY [:tonum [:pick \$jfUD 7 11]];\
    \
          } else={\
    \
            :set jfUY \$jfNY;\
    \
            :if ((\$jfUM<\$jfNM) or ((\$jfUM=\$jfNM) and (\$jfUD\
    ay<\$jfNDay))) do={ :set jfUY (\$jfUY+1) };\
    \
          };\
    \
        };\
    \
        :local jfUe 0;\
    \
        :if (\$jfUY>0) do={\
    \
          :local jfI 1;\
    \
          :set jfUe (((\$jfUY-1)*365) + (((\$jfUY-1)/4) - (((\$j\
    fUY-1)/100)) + (((\$jfUY-1)/400))));\
    \
          :if ((\$jfUM>2) and (((((\$jfUY/4)*4)=\$jfUY) and ((((\
    \$jfUY/100)*100)!=\$jfUY) or (((\$jfUY/400)*400)=\$jfUY)))))\
     do={ :set jfUe (\$jfUe+1) };\
    \
          :while (\$jfI<\$jfUM) do={\
    \
            :set jfUe (\$jfUe + [:tonum [:pick \$jfMLen ((\$jfI-\
    1)*2) ((\$jfI-1)*2+2)]]);\
    \
            :set jfI (\$jfI+1);\
    \
          };\
    \
          :set jfUe (((\$jfUe + \$jfUDay - 1)*86400) + ([:tonum \
    [:pick \$jfUT 0 2]]*3600) + ([:tonum [:pick \$jfUT 3 5]]*60)\
     + [:tonum [:pick \$jfUT 6 8]]);\
    \
        };\
    \
        :if ((\$jfUe>0) and (\$jfNe>0)) do={\
    \
          :set jfRem (\$jfUe - \$jfNe);\
    \
          :if (\$jfRem<0) do={ :set jfRem 0 };\
    \
          :do { /system scheduler remove \$jfReg } on-error={};\
    \
          :if ([:len [/system scheduler find name=\$user]]=0) do\
    ={ :set jfFrozen true };\
    \
        };\
    \
      };\
    \
    };\
    \
  } on-error={ :set jfFrozen false };\
    \
  :if ([:len \$jfReg]=0) do={\
    \
    :set jfRem \"none\";\
    \
  } else={\
    \
    :if (!\$jfFrozen) do={\
    \
      :if (\$jfUntil!=\"\") do={ :set jfRem \$jfUntil } else={ :\
    set jfRem \"none\" };\
    \
    };\
    \
  };\
    \
  :local jfMarker (\$user . \"#paused#\" . \$jfRem);\
    \
  :local jfMac \"\";\
    \
  :local mac \$\"mac-address\";\
    \
  :for i from=0 to=([:len \$mac] - 1) do={\
    \
    :local chr [:pick \$mac \$i]\
    \
    :if (\$chr = \":\") do={ :set \$chr \"\" };\
    \
    :set jfMac (\$jfMac . \$chr);\
    \
  };\
    \
  :local jfFound false;\
    \
  :if ([:len \$jfMac] > 0) do={\
    \
    :local jfMF (\$HSFilePath . \"/data/\" . \$jfMac . \".txt\")\
    ;\
    \
    :if ([:len [/file find name=\$jfMF]]>0) do={\
    \
      :do {\
    \
        :local jfMC [/file get \$jfMF contents];\
    \
        :if ([:find \$jfMC (\$user . \"#\")]=0) do={\
    \
          :if (\$jfMC != \$jfMarker) do={\
    \
            /file set \$jfMF contents=\$jfMarker;\
    \
          };\
    \
          :set jfFound true;\
    \
          :log debug (\"On-Logout(\" . \$user . \"): paused for=\
    [\" . \$jfRem . \"] file=[\" . \$jfMF . \"]\");\
    \
        };\
    \
      } on-error={ :log warning (\"On-Logout(\" . \$user . \"): \
    pause marker failed [\" . \$jfMF . \"]\") };\
    \
    };\
    \
  };\
    \
  :if (!\$jfFound) do={\
    \
    :foreach jfId in=[/file find name~(\"^\" . \$HSFilePath . \"\
    /data/\")] do={\
    \
      :local jfNm \"\";\
    \
      :do { :set jfNm [/file get \$jfId name] } on-error={};\
    \
      :if (\$jfNm != \"\") do={\
    \
        :local jfOurs false;\
    \
        :local jfC \"\";\
    \
        :do {\
    \
          :set jfC [/file get \$jfId contents];\
    \
          :if ([:find \$jfC (\$user . \"#\")]=0) do={ :set jfOur\
    s true };\
    \
        } on-error={};\
    \
        :if (\$jfOurs) do={\
    \
          :do {\
    \
            :if (\$jfC != \$jfMarker) do={\
    \
              /file set \$jfNm contents=\$jfMarker;\
    \
            };\
    \
            :set jfFound true;\
    \
            :log debug (\"On-Logout(\" . \$user . \"): paused fo\
    r=[\" . \$jfRem . \"] file=[\" . \$jfNm . \"]\");\
    \
          } on-error={ :log warning (\"On-Logout(\" . \$user . \"\
    ): pause marker failed [\" . \$jfNm . \"]\") };\
    \
        };\
    \
      };\
    \
    };\
    \
  };\
    \
  :if (!\$jfFound) do={ :log warning (\"On-Logout(\" . \$user . \
    \"): no session file to mark paused\") };\
    \
  :if (\$jfFound) do={\
    \
    :local jfPF (\$HSFilePath . \"/data/paused-\" . \$user . \".\
    txt\");\
    \
    :if ([:len [/file find name=\$jfPF]]=0) do={\
    \
      :do { /file print file=\$jfPF where name=\"dummyfile\" } o\
    n-error={};\
    \
      :local jfPW 50;\
    \
      :while ((\$jfPW>0) and ([:len [/file find name=\$jfPF]]=0)\
    ) do={ :set jfPW (\$jfPW-1); :delay 200ms };\
    \
    };\
    \
    :local jfPFOld \"\";\
    \
    :do { :set jfPFOld [/file get \$jfPF contents] } on-error={}\
    ;\
    \
    :if (\$jfPFOld != \$jfMarker) do={\
    \
      :do {\
    \
        /file set \$jfPF contents=\$jfMarker;\
    \
        :log debug (\"On-Logout(\" . \$user . \"): pause index [\
    \" . \$jfPF . \"]\");\
    \
      } on-error={ :log warning (\"On-Logout(\" . \$user . \"): \
    pause index failed [\" . \$jfPF . \"]\") };\
    \
    };\
    \
  };\
    \
}\
    \
" rate-limit=5M/5M
/interface bridge port
add bridge="bridge1 HS" interface=ether2AP multicast-router=disabled
add bridge="bridge1 HS" interface=ether3AP multicast-router=disabled
add bridge="bridge1 HS" interface=ether4AP
/interface list member
add interface=pppoe-out1 list=WAN
add interface="bridge1 HS" list=LAN
add interface=ether1ISP list=WAN
/ip address
# NOTE: 192.168.7.1/24 is a second management subnet on the same bridge.
# Remove that line if you do not use it.
add address=10.0.0.1/24 interface="bridge1 HS" network=10.0.0.0
add address=192.168.7.1/24 interface="bridge1 HS" network=192.168.7.0
/ip dhcp-client
add interface=ether1ISP use-peer-dns=no use-peer-ntp=no
# EDIT: optional static lease for the vendo. Add its MAC address and remove #.
#/ip dhcp-server lease
#add address=10.0.0.254 mac-address=AA:BB:CC:DD:EE:FF server=dhcp1
/ip dhcp-server network
add address=10.0.0.0/24 comment="hotspot network" gateway=10.0.0.1
add address=192.168.7.0/24 gateway=192.168.7.1
/ip dns
set allow-remote-requests=yes servers=8.8.8.8,1.1.1.1
/ip firewall filter
add action=accept chain=input comment=vendo src-address=10.0.0.254
add action=accept chain=forward comment="hotspot before fasttrack" dst-port=\
    80,443 out-interface-list=WAN protocol=tcp src-address=10.0.0.0/16
add action=passthrough chain=unused-hs-chain comment=\
    "place hotspot rules here" disabled=yes
/ip firewall nat
add action=passthrough chain=unused-hs-chain comment=\
    "place hotspot rules here" disabled=yes
add action=masquerade chain=srcnat out-interface-list=WAN
/ip hotspot ip-binding
add address=10.0.0.254 to-address=10.0.0.254 type=bypassed
/ip hotspot walled-garden
add comment="place hotspot rules here" disabled=yes
/ip hotspot walled-garden ip
add action=accept disabled=no dst-address=10.0.0.254 !dst-address-list \
    !dst-port !protocol !src-address !src-address-list
/system clock
set time-zone-name=Asia/Manila
/system ntp client
set enabled=yes primary-ntp=216.239.35.8 secondary-ntp=216.239.35.4
/system package update
set channel=long-term
/system scheduler
add interval=1h name=juanfi-site-id on-event=\
    "/system script run juanfi-site-id" policy=ftp,read,write,test \
    start-time=startup
/system script
add dont-require-permissions=no name=juanfi-site-id policy=\
    ftp,read,write,test source="\
    \
  :local existing \"\";\
    \
  :do { :set existing [/file get [find name=\"flash/hotspot/data\
    /site-id.txt\"] contents] } on-error={ :set existing \"\" };\
    \
  :if (\$existing = \"\") do={\
    \
    :do { :set existing [/file get [find name=\"hotspot/data/sit\
    e-id.txt\"] contents] } on-error={ :set existing \"\" };\
    \
  };\
    \
  :if (\$existing = \"\") do={\
    \
    :local sn \"\";\
    \
    :do { :set sn [/system routerboard get serial-number] } on-e\
    rror={};\
    \
    :if ([:len \$sn] < 4) do={ :set sn \"hsprof1\" };\
    \
    # use whichever folder really holds the portal, whatever the\
     profile is called\
    \
    :local hsDir \"\";\
    \
    :do { :set hsDir [/ip hotspot profile get [find name=\"hspro\
    f1\"] html-directory] } on-error={ :set hsDir \"\" };\
    \
    :if ((\$hsDir = \"\") or ([/file find name=(\$hsDir . \"/por\
    tal.html\")] = \"\")) do={\
    \
      :foreach c in={\"flash/hotspot\"; \"hotspot\"} do={\
    \
        :if ((\$hsDir = \"\") and ([/file find name=(\$c . \"/po\
    rtal.html\")] != \"\")) do={ :set hsDir \$c };\
    \
      };\
    \
    };\
    \
    :if (\$hsDir = \"\") do={ :set hsDir \"hotspot\" };\
    \
    :local dataDir (\$hsDir . \"/data\");\
    \
    :if ([/file find name=\$dataDir] = \"\") do={\
    \
      :do { /file print file=(\$dataDir . \"/.keep\") where name\
    =\"dummyfile\" } on-error={};\
    \
      :local w 15;\
    \
      :while ((\$w > 0) and ([/file find name=(\$dataDir . \"/.k\
    eep\")] = \"\")) do={ :set w (\$w - 1); :delay 200ms };\
    \
      :do { /file remove (\$dataDir . \"/.keep\") } on-error={};\
    \
    };\
    \
    :local f (\$dataDir . \"/site-id.txt\");\
    \
    :if ([/file find name=\$f] = \"\") do={\
    \
      :do { /file print file=\$f where name=\"dummyfile\" } on-e\
    rror={};\
    \
      :local y 25;\
    \
      :while ((\$y > 0) and ([/file find name=\$f] = \"\")) do={\
     :set y (\$y - 1); :delay 200ms };\
    \
    };\
    \
    # write only when empty: spares the flash and keeps a custom\
     id\
    \
    :local cur \"\";\
    \
    :do { :set cur [/file get [find name=\$f] contents] } on-err\
    or={};\
    \
    :if (\$cur = \"\") do={\
    \
      :do { /file set \$f contents=\$sn } on-error={ :log warnin\
    g \"site-id scheduler: write failed\" };\
    \
    };\
    \
  };\
    \
"
/tool netwatch
add comment="vendo net status" down-script="/file print file=\"flash/hotspot/data/netstatus.txt\" where name=\"dummyfile\"; :local x 3; :while (\$x>0 and ([/file find name=\"hotspot/data/netstatus.txt\"]=\"\")) do={ :set x (\$x-1); :delay 1s }; /file set hotspot/data/netstatus.txt contents=\"down\"" host=8.8.8.8 timeout=16m40s up-script="/file print file=\"flash/hotspot/data/netstatus.txt\" where name=\"dummyfile\"; :local x 3; :while (\$x>0 and ([/file find name=\"hotspot/data/netstatus.txt\"]=\"\")) do={ :set x (\$x-1); :delay 1s }; /file set hotspot/data/netstatus.txt contents=\"up\""
