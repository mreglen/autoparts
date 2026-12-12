# Redesign implementation status (working memory)

## Decisions
- Whole mobile catalog: mobile/app (staff+client) + mobile/seller + shared code.
- Strictly per Penpot «Свой Гараж — Mobile Redesign»; gaps by analogy.
- Staff tabs per Ops v2 nav frame: Сегодня/Записи/Заказы/План/Чаты/Ещё (Склад/Финансы/Отчёты/Клиенты/Настройки → «Ещё»).
- Light theme only for now. Font: Golos Text. Brand #2563eb (v2 screens), NOT #1366d6 (old Foundations board).
- Accent/CTA orange #f97316. bg #f4f7fa. surface #fff. border #dce4ec. ink #0f172a/#64748b.
- Radius: inputs 14, rows 16-17, cards 20, hero 24, sheets 28, buttons/chips pill. Screen padding 20.

## Done
- shared/theme/tokens.ts — new palette/typography/radius/spacing (hand-owned, not generated).
- shared/theme/fonts.ts + shared/assets/fonts/GolosText-{Regular,Medium,SemiBold,Bold}.ttf.
- shared/theme/useTheme.ts — light-only (colors: brand/brandStrong/brandSoft/accent/accentSoft/background/surface*/ink*/line*/success*/warning*/danger*).
- expo-font ~58.0.12 + lucide-react-native 1.88.0 added to both apps' package.json.
- New shared UI kit: AppText, AppTextInput, Button (primary/cta/secondary/danger/ghost), Card, Badge (success/warning/danger/brand/neutral), Chip, IconBubble, SectionHeader, EmptyState, TextField, TabBar; restyled ListRow/Screen/SearchField/MoneyField/DateField/Sheet(28)/StaleDataBadge(lucide).
- codemod-apptext.mjs run — 78 files: `Text`/`TextInput` from react-native → AppText aliases (import { AppText as Text } from "@sg/shared/components/ui").
- App.tsx both apps: useAppFonts gate, StatusBar dark, initThemeMode removed.
- MoreScreen/ClientMoreScreen: theme toggle removed.
- Navigation: RootNavigator (app) tabs Сегодня/Записи/Заказы/План/Чаты/Ещё + custom TabBar + lucide icons; ClientTabs same TabBar (Гараж/Записи/Чаты/Поиск/Корзина(badge)/Ещё); seller RootNavigator same TabBar (Заказы/Запчасти/Склад/Сообщения/Ещё).
- Both apps `tsc --noEmit` clean.

## Extraction notes
- mobile/docs/penpot-extract/foundations.md — tokens + component specs.
- mobile/docs/penpot-extract/navigation.md — tab bar + menu row + screen title pattern.
- Penpot MCP session id was epbyjupkx7; plugin tab suspends when unfocused — retry; export_shape is BROKEN server-side (WASM panic) — use structured extraction only.

## Extraction COMPLETE
- All 17 pages dumped to mobile/docs/penpot-extract/pages/*.json (wrapper: {"result":[boards]}).
- deep() serializer: n=name,t=type,x/y/w/h,r=radius,f=fill,s=stroke,font,ff(non-Golos),text,c=children (icons skipped as 'group').
- Hero gradient: #0b4fb3→#3b93f7 vertical. Icon bubble fill #eaf3ff, badge soft #eff6ff.
- Client pages (19-26) use OLD indigo palette (#4f46e5/#172033/#667085/#f5f7fb/#eef2ff) — map to new tokens when implementing.
- export_shape BROKEN (WASM panic) — no PNGs; JSON structure is source of truth.

## NEW shared blocks (ui/)
ScreenHeader (tab header 26/800+sub 13/400+right icons), DetailHeader (back chevron+21/800), StatCard (r17, value 20/800 tone, label 10.5/500), ProgressBar (h6 r3), DatePill (46x58 r17), HeroCard (LinearGradient #0b4fb3→#3b93f7, expo-linear-gradient ~15.0.7 ADDED to both apps).
EmptyState props: icon/title/subtitle/actionTitle/onAction.

## Screens DONE (staff tabs + login)
TodayScreen (ScreenHeader+3 StatCards+amber alert+payroll+лента дня rows+quick actions), OrdersScreen (search+chips+filter sheet+rows+CTA button), BookingsScreen, PlannerScreen (DatePill week row + zone cards w/ colored blocks), ChatsScreen (chips Все/Непрочитанные/По заказам + context badge), MoreScreen (profile card+menu rows+signout), LoginScreen (gradient hero + white panel r28 overlap).
Row pattern: white surface + 1px line border, r17, IconBubble 40-42 + title 14.5/700-800 + sub 11.5/400 muted + Badge right + ChevronRight.

## Screens DONE (staff — ALL, tsc clean)
Tabs + Login + Warehouse (4 chips->2 tabs Остатки/Возвраты, rows r14, Поступление/Списание buttons) + Finance (ScreenHeader+chips Поступления/Расходы/Долги+period bar+4 method cards 49% as filter+rows) + Clients (search+4 chips+3 StatCards+person rows avatar 44 #eaf3ff+badge активен/долг/новый+plus in header) + Reports (ScreenHeader+restyled helpers via codemod) + Settings (DetailHeader+SectionHeader+white cards) + Employees/Contractors/ExpenseArticles (DetailHeader+plus+list rows+form sheets w/ TextField+Chip+Button) + Notifications (DetailHeader+white rows r14+unread dot) + BookingDetail (DetailHeader+badge+info card+pill buttons) + BookingForm (TextField+DateField+Button) + OrderDetail (DetailHeader+2 badges+pill btn row+SectionCards+pay sheet) + OrderForm (codemod: lucide+field style+white cards) + ChatThread (bubbles white/brand r18+context bar) + NewClientChat + Search/Section/Placeholder (EmptyState).

## Patterns for remaining work
- IconBubble size=40 children=lucide 18-20px; ListRow title/subtitle/right/icon props; Badge title+variant(success/warning/danger/brand/neutral); Chip title+active; StatCard value+label+tone; Button title/onPress/variant(primary|secondary|danger|ghost|cta)/loading/style; Screen scroll={false} + inner ScrollView+RefreshControl tintColor=brand; DetailHeader title/subtitle/onBack/right; EmptyState icon/title/subtitle/actionTitle/onAction; TextField label/error; MoneyField (NO label prop); SearchField value/onChangeText/placeholder only.
- Client pages 19-26 in penpot-extract use indigo palette — map #4f46e5→brand #2563eb, #172033→ink, #667085→inkMuted, #f5f7fb→background, #eef2ff→brandSoft.

## Client screens DONE (all 18, tsc clean)
Garage+Bookings (ScreenHeader+IconBubble rows+Badge status+Button CTA), More (menu groups), History (ui Chip+badge/money trailing), Purchases (Chip tabs+white order cards+QR), Vehicle (DetailHeader+IconBubble hero+fields card+Buttons), VehicleForm (field style+Chip+Button), BookingForm (FieldLabel+Chip+Button), Vin x5 (DetailHeader+white rows r14/17+IconBubble+Sheet rows), Search (white search bar r14+quick Chips+part cards r17), Cart (white rows+steppers+basket chips h32+totals card r20+sheets), Checkout (DetailHeader+SectionHeader+field inputs+white cards+Square/SquareCheck+Buttons), Payment (DetailHeader+ResultCard white r22 lucide icons+QR+Buttons), PartDetail (DetailHeader+hero card r20+stock rows+stepper+analogs), Order (SectionTitle 16.5/800+white cards r17+PDF pill button).
Note: scripts/fix_*.py one-off codemods left in mobile/app/scripts/ — can delete later.

## Seller progress
- DONE: icons codemod (mobile/seller/scripts/restyle.py) — all Ionicons->lucide in 9 screens + NotificationsBell, tsc clean.
- TODO seller: ScreenHeader/DetailHeader headers (0 files use them), 29 surfaceSubtle card blocks -> white+border, tab screens (Warehouse/Orders/Parts/PendingParts/Chats/More/Notifications) + detail screens (OrderDetail, PartDetail, PendingPartDetail, StockDocument, InventorySession, PrintLabel, PrinterSettings, PartCreate/Edit, Scan, Login).

## TODO (big)
- Seller screens: headers + card surfaces + empty states (~21 files mobile/seller/src/screens).
- Restyle minor: OfflineBanner, AppUpdatePrompt, shared/screens (WrongApp, ChangePassword), ExpenseFormSheet.
- Update mobile/docs/design-system.md, e2e labels, verify both apps tsc/lint/export:android.

## Seller DONE
- Ionicons->lucide in all screens (restyle.py codemod), ScreenHeader added to Warehouse/Orders/Parts/Chats/More/PendingParts/Notifications (fix import paths after codemod — it inserted ScreenHeader into @sg/shared/api imports in Chats/Notifications).
- RootNavigator already uses native headers with new tokens (surface bg + ink tint) — left as is.
- LoginScreen fully rewritten (~120 lines) in staff-login style.
- seller tsc clean; eslint only pre-existing import/no-duplicates warnings (38).

## System screens + cleanup DONE
- ExpenseFormSheet, NotificationsBell (Bell), Placeholder/Section (icon param now optional string, renders lucide Package; no callers pass icon), OfflineBanner (CloudOff), DatePickerField (CalendarDays), AppUpdatePrompt (pill buttons), WrongAppScreen + ChangePasswordScreen (Button + white panel r28 + field style).
- ZERO Ionicons imports left in mobile/app and mobile/seller.
- app eslint: 0 errors; remaining warnings only import/no-duplicates (AppText as Text pattern, project-wide).
- Dead codemod artifacts removed: FinanceScreen dangling expression, unused imports (ActivityIndicator/ScrollView/Pressable/RefreshCw/colors/icon).

## Remaining
- mobile/docs/design-system.md refresh, e2e labels, final export check.
