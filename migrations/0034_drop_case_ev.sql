-- «Окупается ли кейс» считался по средним CSGO Trader — данные удаляем.
DELETE FROM meta WHERE key IN ('case_ev', 'caseev_recent');
