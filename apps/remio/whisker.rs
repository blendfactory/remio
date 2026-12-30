fn main() {
    whisker_cng::run(|app| {
        app.name("Remio")
            .bundle_id("dev.remio.local")
            .background("#FBF8F1")
            .version("0.1.0")
            .build_number(1);

        app.android(|a| {
            a.package("dev.remio.local")
                .application_id("dev.remio.local")
                .launcher_activity(".MainActivity")
                .min_sdk(24)
                .target_sdk(34);
        });

        app.ios(|i| {
            i.bundle_id("dev.remio.local")
                .scheme("Remio")
                .deployment_target("15.0");
        });
    });
}
