import "react-native-gesture-handler";
import "./global.css";
import { registerRootComponent } from "expo";
import { Platform } from "react-native";

import App from "./App";
import { initSentry } from "./src/telemetry/sentry";
import { registerAndroidWidgets } from "./src/widgets/android/taskHandler";

initSentry();
if (Platform.OS === "android") registerAndroidWidgets();
registerRootComponent(App);
