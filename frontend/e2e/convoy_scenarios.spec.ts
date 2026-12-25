// @scenario convoy_scenarios
// @order 8
// @description Backend-authoritative convoy reachability: fleet-in-port guard, a convoy ordered on the map with sea zones never lit or orderable as landings (#142), ocean-blue chained vs solid-green active highlights, outline-only convoys through another power's fleet, no convoy highlights on Hold, dead-end path filtering, Fog of War isolation, broken chains, 4-ship Trans-Med convoy, British Isles unlocking, and bicoastal landing.
import { expect, test } from './fixtures';
import {
  clickProvince,
  postOrder,
  ScenarioRecorder,
  seedScenario,
  spawnUnit,
} from './helpers';
import { createSandbox, openSandbox } from './sandbox';

test.describe('Scenario: Convoy Reachability and Chain Scenarios', () => {
  test('verifies ocean-blue potential convoys, solid-green active chains, path filtering, and Fog of War isolation', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const recorder = new ScenarioRecorder('convoy_scenarios');
    recorder.attachListeners(page);

    try {
      const board = await createSandbox('standard_1901', 'FRANCE');
      await openSandbox(page, board);
      await page.waitForSelector('[data-testid="unit-token"]', {
        timeout: 15000,
      });

      // 1. Fleet in port (F BRE) has no Convoy button
      const fleetBre = page.locator(
        '[data-testid="unit-token"][data-unit-id="FRA_F_BRE"]',
      );
      await fleetBre.click();
      const unitMenu = page.locator('[data-testid="unit-floating-menu"]');
      await expect(unitMenu).toBeVisible();
      await expect(
        unitMenu.getByRole('button', { name: 'Convoy' }),
      ).toHaveCount(0);
      await recorder.recordStep(page, '01_fleet_in_port_convoy_disabled');
      await page.locator('[data-testid="floating-close-btn"]').click();

      // 2. Spawn F ENG, A PIC, and F NTH: check CONVOY_PICK_ARMY & CONVOY_PICK_TARGET
      await spawnUnit('FRANCE', 'F', 'ENG', board.gameId);
      await spawnUnit('FRANCE', 'A', 'PIC', board.gameId);
      await spawnUnit('ENGLAND', 'F', 'NTH', board.gameId);
      await openSandbox(page, board);
      await page.waitForSelector('[data-testid="unit-token"]', {
        timeout: 15000,
      });

      const fleetEng = page.locator(
        '[data-testid="unit-token"][data-unit-id="FRA_F_ENG"]',
      );
      await fleetEng.click();
      await page
        .locator('[data-testid="unit-floating-menu"]')
        .getByRole('button', { name: 'Convoy' })
        .click();
      await expect(
        page.locator('[data-testid="floating-menu-hint"]'),
      ).toContainText('green = adjacent shore, blue = via fleet chain');
      await expect(
        page.locator('[data-testid="province-path"][data-province-id="PIC"]'),
      ).toHaveAttribute('data-reachable-color', 'green');
      await recorder.recordStep(page, '02_fleet_at_sea_convoy_step1_pick_army');

      // 3. Pick A PIC -> direct Channel coasts are green, chained North Sea coasts are ocean blue!
      const armyPic = page.locator(
        '[data-testid="unit-token"][data-unit-id="FRA_A_PIC"]',
      );
      await armyPic.click();
      await expect(
        page.locator('[data-testid="floating-menu-hint"]'),
      ).toContainText('green = direct / ready, blue = multi-ship chain');
      await expect(
        page.locator('[data-testid="province-path"][data-province-id="WAL"]'),
      ).toHaveAttribute('data-reachable-color', 'green');
      await expect(
        page.locator('[data-testid="province-path"][data-province-id="NWY"]'),
      ).toHaveAttribute('data-reachable-color', 'blue');
      // Sea zones are never lit as convoy landings (#142), and clicking one orders nothing.
      const maoPath = page.locator(
        '[data-testid="province-path"][data-province-id="MAO"]',
      );
      await expect(maoPath).not.toHaveAttribute('data-reachable-color');
      await expect(maoPath).not.toHaveAttribute('fill', '#4ade80');
      await recorder.recordStep(
        page,
        '03_convoy_step2_pick_target_destinations',
      );
      await clickProvince(page, 'MAO');
      await expect(
        page.locator(
          '[data-testid="order-arrow"][data-order-unit="FRA_F_ENG"][data-order-type="CONVOY"]',
        ),
      ).toHaveCount(0);
      // The stray click leaves the convoy menu; Escape clears whatever is still selected.
      await page.keyboard.press('Escape');

      // 4. Select A PIC in Move mode: unconfirmed convoy coasts (WAL, LON, NWY) are ocean blue
      await armyPic.click();
      await expect(
        page.locator('[data-testid="province-path"][data-province-id="WAL"]'),
      ).toHaveAttribute('data-reachable-color', 'blue');
      await recorder.recordStep(
        page,
        '04_army_move_mode_potential_convoy_targets',
      );

      // 5. Order F ENG C A PIC -> WAL on the map (Wales picked by clicking inside its own
      //    shape): the convoy arrow is drawn, and WAL turns solid green for the army, with no
      //    reticle drawn over it!
      await page.keyboard.press('Escape');
      await fleetEng.click();
      await page
        .locator('[data-testid="unit-floating-menu"]')
        .getByRole('button', { name: 'Convoy' })
        .click();
      await armyPic.click();
      await clickProvince(page, 'WAL');
      await expect(
        page.locator(
          '[data-testid="order-arrow"][data-order-unit="FRA_F_ENG"][data-order-type="CONVOY"][data-order-target="WAL"]',
        ),
      ).toBeVisible();
      await armyPic.click();
      await expect(
        page.locator('[data-testid="province-path"][data-province-id="WAL"]'),
      ).toHaveAttribute('data-reachable-color', 'green');
      await expect(
        page.locator('[data-testid="reachable-reticle"]'),
      ).toHaveCount(0);
      await recorder.recordStep(
        page,
        '05_army_move_mode_active_convoy_chain_to_wales',
      );

      // 6. Multi-ship active convoy chain to Spain (F ENG + F MAO -> SPA is green)
      //    AND dead-end check: for F MAO -> A PIC, LON/WAL are NOT reachable through MAO!
      await spawnUnit('FRANCE', 'F', 'MAO', board.gameId);
      await openSandbox(page, board);
      await page.waitForSelector('[data-testid="unit-token"]', {
        timeout: 15000,
      });
      await page
        .locator('[data-testid="unit-token"][data-unit-id="FRA_F_MAO"]')
        .click();
      await page
        .locator('[data-testid="unit-floating-menu"]')
        .getByRole('button', { name: 'Convoy' })
        .click();
      // Drag the floating menu header up so it doesn't cover Picardy on the map
      const maoMenuHeader = page.locator(
        '[data-testid="floating-menu-header"]',
      );
      const headerBox = await maoMenuHeader.boundingBox();
      if (headerBox) {
        const cx = headerBox.x + headerBox.width / 2;
        const cy = headerBox.y + headerBox.height / 2;
        await page.mouse.move(cx, cy);
        await page.mouse.down();
        await page.mouse.move(cx, cy - 160, { steps: 5 });
        await page.mouse.up();
      }
      await page
        .locator('[data-testid="unit-token"][data-unit-id="FRA_A_PIC"]')
        .click();
      // LON and NWY bypass MAO and must NOT have data-reachable-color!
      await expect(
        page.locator('[data-testid="province-path"][data-province-id="LON"]'),
      ).not.toHaveAttribute('data-reachable-color', /.+/);
      await expect(
        page.locator('[data-testid="province-path"][data-province-id="SPA"]'),
      ).toHaveAttribute('data-reachable-color', 'blue');

      await postOrder(
        {
          unit_id: 'FRA_F_ENG',
          power: 'FRANCE',
          unit_type: 'F',
          origin: 'ENG',
          order_type: 'CONVOY',
          aux_unit_origin: 'PIC',
          target: 'SPA',
        },
        board.gameId,
      );
      await postOrder(
        {
          unit_id: 'FRA_F_MAO',
          power: 'FRANCE',
          unit_type: 'F',
          origin: 'MAO',
          order_type: 'CONVOY',
          aux_unit_origin: 'PIC',
          target: 'SPA',
        },
        board.gameId,
      );
      await openSandbox(page, board);
      await page.waitForSelector('[data-testid="unit-token"]', {
        timeout: 15000,
      });
      await page
        .locator('[data-testid="unit-token"][data-unit-id="FRA_A_PIC"]')
        .click();
      await expect(
        page.locator('[data-testid="province-path"][data-province-id="SPA"]'),
      ).toHaveAttribute('data-reachable-color', 'green');
      await expect(
        page.locator('[data-testid="reachable-reticle"]'),
      ).toHaveCount(0);
      await recorder.recordStep(
        page,
        '06_multi_ship_active_convoy_chain_to_spain',
      );

      // 7. Clicking bicoastal SPA for A PIC commits MOVE -> Spain [via Convoy] with no fleet coast modal
      await page
        .locator('[data-testid="province-path"][data-province-id="SPA"]')
        .click();
      await expect(page.locator('[data-testid="coast-picker"]')).toHaveCount(0);
      await expect(
        page.locator(
          '[data-testid="order-arrow"][data-order-unit="FRA_A_PIC"][data-order-target="SPA"]',
        ),
      ).toBeVisible();
      await recorder.recordStep(
        page,
        '07_army_convoy_bicoastal_landing_direct_no_modal',
      );

      // 8. Broken chain (F ENG + F WES with MAO empty): SPA is unlit
      await seedScenario('standard_1901', board.gameId, 'FRANCE');
      await spawnUnit('FRANCE', 'A', 'PIC', board.gameId);
      await spawnUnit('FRANCE', 'F', 'ENG', board.gameId);
      await spawnUnit('FRANCE', 'F', 'WES', board.gameId);
      await postOrder(
        {
          unit_id: 'FRA_F_ENG',
          power: 'FRANCE',
          unit_type: 'F',
          origin: 'ENG',
          order_type: 'CONVOY',
          aux_unit_origin: 'PIC',
          target: 'SPA',
        },
        board.gameId,
      );
      await postOrder(
        {
          unit_id: 'FRA_F_WES',
          power: 'FRANCE',
          unit_type: 'F',
          origin: 'WES',
          order_type: 'CONVOY',
          aux_unit_origin: 'PIC',
          target: 'SPA',
        },
        board.gameId,
      );
      await openSandbox(page, board);
      await page.waitForSelector('[data-testid="unit-token"]', {
        timeout: 15000,
      });
      await page
        .locator('[data-testid="unit-token"][data-unit-id="FRA_A_PIC"]')
        .click();
      await expect(
        page.locator('[data-testid="province-path"][data-province-id="SPA"]'),
      ).not.toHaveAttribute('data-reachable-color', /.+/);
      await recorder.recordStep(
        page,
        '08_broken_chain_missing_fleet_spain_unlit',
      );

      // 9. 4-Fleet Trans-Mediterranean Grand Convoy (TUR A SYR -> SPA across EAS -> ION -> TYS -> WES)
      await seedScenario('standard_1901', board.gameId, 'TURKEY');
      await spawnUnit('TURKEY', 'A', 'SYR', board.gameId);
      for (const sea of ['EAS', 'ION', 'TYS', 'WES']) {
        await spawnUnit('TURKEY', 'F', sea, board.gameId);
        await postOrder(
          {
            unit_id: `TUR_F_${sea}`,
            power: 'TURKEY',
            unit_type: 'F',
            origin: sea,
            order_type: 'CONVOY',
            aux_unit_origin: 'SYR',
            target: 'SPA',
          },
          board.gameId,
        );
      }
      await openSandbox(page, board);
      await page.waitForSelector('[data-testid="unit-token"]', {
        timeout: 15000,
      });
      await page
        .locator('[data-testid="unit-token"][data-unit-id="TUR_A_SYR"]')
        .click();
      await expect(
        page.locator('[data-testid="province-path"][data-province-id="SPA"]'),
      ).toHaveAttribute('data-reachable-color', 'green');
      await recorder.recordStep(
        page,
        '09_trans_med_4_fleet_convoy_spain_green',
      );

      // 10. Mixed-power Fog-of-War & diagnostic isolation in Sandbox:
      //     France orders A PIC -> NWY + F ENG C A PIC -> NWY; England secretly orders F NTH C A PIC -> NWY
      await seedScenario('standard_1901', board.gameId, 'FRANCE');
      await spawnUnit('FRANCE', 'A', 'PIC', board.gameId);
      await spawnUnit('FRANCE', 'F', 'ENG', board.gameId);
      await spawnUnit('ENGLAND', 'F', 'NTH', board.gameId);
      await postOrder(
        {
          unit_id: 'FRA_A_PIC',
          power: 'FRANCE',
          unit_type: 'A',
          origin: 'PIC',
          order_type: 'MOVE',
          target: 'NWY',
          via_convoy: true,
        },
        board.gameId,
      );
      await postOrder(
        {
          unit_id: 'FRA_F_ENG',
          power: 'FRANCE',
          unit_type: 'F',
          origin: 'ENG',
          order_type: 'CONVOY',
          aux_unit_origin: 'PIC',
          target: 'NWY',
        },
        board.gameId,
      );
      await postOrder(
        {
          unit_id: 'ENG_F_NTH',
          power: 'ENGLAND',
          unit_type: 'F',
          origin: 'NTH',
          order_type: 'CONVOY',
          aux_unit_origin: 'PIC',
          target: 'NWY',
        },
        board.gameId,
      );
      await openSandbox(page, board);
      await page.waitForSelector('[data-testid="unit-token"]', {
        timeout: 15000,
      });

      const picCard = page.locator(
        '[data-testid="unit-macro-card"][data-unit-id="FRA_A_PIC"]',
      );
      await expect(picCard).toBeVisible();
      // Picardy card shows ONLY its own 1 info note — never F ENG's note and never England's North Sea note!
      const picInfoToggle = picCard.locator(
        '[data-testid="btn-unit-warning-toggle"][data-severity="info"]',
      );
      await expect(picInfoToggle).toBeVisible();
      await picInfoToggle.click();
      await expect(
        picCard.locator('[data-testid="unit-diagnostic-alert"]'),
      ).toHaveCount(1);
      await expect(picCard).not.toContainText('North Sea');
      await recorder.recordStep(
        page,
        '10_france_view_single_info_no_foreign_bleed',
      );

      // 11. England's F NTH (the sandbox commands every nation): Convoy Step 1 keeps Picardy in
      //     Ocean Blue (via fleet chain), even when A PIC is moving!
      await page
        .locator('[data-testid="unit-token"][data-unit-id="ENG_F_NTH"]')
        .click();
      await page
        .locator('[data-testid="unit-floating-menu"]')
        .getByRole('button', { name: 'Convoy' })
        .click();
      await expect(
        page.locator('[data-testid="province-path"][data-province-id="PIC"]'),
      ).toHaveAttribute('data-reachable-color', 'blue');
      await recorder.recordStep(
        page,
        '11_england_nth_convoy_pick_army_picardy_blue',
      );

      // 12. A convoy only another power's fleet can carry is a dashed outline, not a fill,
      //     and a chosen Hold lights no convoy destination at all.
      await seedScenario('standard_1901', board.gameId, 'FRANCE');
      await spawnUnit('FRANCE', 'A', 'PIC', board.gameId);
      await spawnUnit('ENGLAND', 'F', 'ENG', board.gameId);
      await openSandbox(page, board);
      await page.waitForSelector('[data-testid="unit-token"]', {
        timeout: 15000,
      });
      await page
        .locator('[data-testid="unit-token"][data-unit-id="FRA_A_PIC"]')
        .click();
      const walPath = page.locator(
        '[data-testid="province-path"][data-province-id="WAL"]',
      );
      await expect(walPath).toHaveAttribute('data-reachable-color', 'outline');
      await expect(walPath).toHaveAttribute('stroke-dasharray', '6 3');
      // The Map Table's own width: wider than its other outlines, since this one has no tint.
      await expect(walPath).toHaveAttribute('stroke-width', '3.6');
      await recorder.recordStep(page, '12_foreign_fleet_convoy_outline_only');

      await postOrder(
        {
          unit_id: 'FRA_A_PIC',
          power: 'FRANCE',
          unit_type: 'A',
          origin: 'PIC',
          order_type: 'HOLD',
        },
        board.gameId,
      );
      await openSandbox(page, board);
      await page.waitForSelector('[data-testid="unit-token"]', {
        timeout: 15000,
      });
      await page
        .locator('[data-testid="unit-token"][data-unit-id="FRA_A_PIC"]')
        .click();
      await expect(
        page.locator('[data-testid="unit-floating-menu"]'),
      ).toBeVisible();
      await expect(walPath).not.toHaveAttribute('data-reachable-color', /.+/);
      await recorder.recordStep(page, '13_hold_lights_no_convoy_destinations');

      // 14. Adjacent coastal VIA with F ENG holding warns Missing Fleet Convoy (#768), desktop + phone
      await seedScenario('standard_1901', board.gameId, 'FRANCE');
      await spawnUnit('FRANCE', 'A', 'PIC', board.gameId);
      await spawnUnit('FRANCE', 'F', 'ENG', board.gameId);
      await postOrder(
        {
          unit_id: 'FRA_A_PIC',
          power: 'FRANCE',
          unit_type: 'A',
          origin: 'PIC',
          order_type: 'MOVE',
          target: 'BRE',
          via_convoy: true,
        },
        board.gameId,
      );
      await openSandbox(page, board);
      await page.waitForSelector('[data-testid="unit-token"]', {
        timeout: 15000,
      });
      const picCardAdj = page.locator(
        '[data-testid="unit-macro-card"][data-unit-id="FRA_A_PIC"]',
      );
      await picCardAdj
        .locator('[data-testid="btn-unit-warning-toggle"]')
        .click();
      await expect(picCardAdj).toContainText('Missing Fleet Convoy to Brest');
      await recorder.recordStep(page, '14_adjacent_via_broken_convoy_desktop');

      const phoneCtx = await page
        .context()
        .browser()!
        .newContext({
          viewport: { width: 390, height: 844 },
          hasTouch: true,
          isMobile: true,
        });
      try {
        const phonePage = await phoneCtx.newPage();
        await openSandbox(phonePage, board);
        await phonePage.waitForSelector('[data-testid="unit-token"]', {
          timeout: 15000,
        });
        const handle = phonePage.locator('[data-testid="bottom-sheet-handle"]');
        await handle.tap();
        await handle.tap();
        const phonePicCard = phonePage.locator(
          '[data-testid="unit-macro-card"][data-unit-id="FRA_A_PIC"]',
        );
        await expect(phonePicCard).toBeVisible();
        await phonePicCard
          .locator('[data-testid="btn-unit-warning-toggle"]')
          .click();
        await expect(phonePicCard).toContainText(
          'Missing Fleet Convoy to Brest',
        );
        await recorder.recordStep(
          phonePage,
          '14_adjacent_via_broken_convoy_phone',
        );

        // 15. Legal adjacent convoy swap (F ENG C A BRE -> PIC, A BRE -> PIC plain, A PIC -> BRE plain)
        //     emits NO Illegal Direct Swap warning (#768), desktop + phone
        await seedScenario('standard_1901', board.gameId, 'FRANCE');
        await spawnUnit('FRANCE', 'A', 'PIC', board.gameId);
        await spawnUnit('FRANCE', 'A', 'BRE', board.gameId);
        await spawnUnit('FRANCE', 'F', 'ENG', board.gameId);
        await postOrder(
          {
            unit_id: 'FRA_F_ENG',
            power: 'FRANCE',
            unit_type: 'F',
            origin: 'ENG',
            order_type: 'CONVOY',
            aux_unit_origin: 'BRE',
            target: 'PIC',
          },
          board.gameId,
        );
        await postOrder(
          {
            unit_id: 'FRA_A_BRE',
            power: 'FRANCE',
            unit_type: 'A',
            origin: 'BRE',
            order_type: 'MOVE',
            target: 'PIC',
            via_convoy: false,
          },
          board.gameId,
        );
        await postOrder(
          {
            unit_id: 'FRA_A_PIC',
            power: 'FRANCE',
            unit_type: 'A',
            origin: 'PIC',
            order_type: 'MOVE',
            target: 'BRE',
            via_convoy: false,
          },
          board.gameId,
        );

        await openSandbox(page, board);
        await page.waitForSelector('[data-testid="unit-token"]', {
          timeout: 15000,
        });
        await expect(page.locator('body')).not.toContainText(
          'Illegal Direct Swap',
        );
        await recorder.recordStep(
          page,
          '15_adjacent_convoy_swap_no_false_bounce_desktop',
        );

        await openSandbox(phonePage, board);
        await phonePage.waitForSelector('[data-testid="unit-token"]', {
          timeout: 15000,
        });
        await handle.tap();
        await handle.tap();
        await expect(
          phonePage.locator(
            '[data-testid="unit-macro-card"][data-unit-id="FRA_A_PIC"]',
          ),
        ).toBeVisible();
        await expect(phonePage.locator('body')).not.toContainText(
          'Illegal Direct Swap',
        );
        await recorder.recordStep(
          phonePage,
          '15_adjacent_convoy_swap_no_false_bounce_phone',
        );
      } finally {
        await phoneCtx.close();
      }

      recorder.finalize('PASSED');
    } catch (err) {
      recorder.finalize('FAILED');
      throw err;
    }
  });
});
