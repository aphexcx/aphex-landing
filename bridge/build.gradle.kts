plugins {
    application
    kotlin("jvm") version "2.5.0"
    kotlin("plugin.serialization") version "2.5.0"
}

repositories {
    mavenCentral()
}

kotlin {
    jvmToolchain(17)
}

dependencies {
    implementation("org.deepsymmetry:beat-link:8.0.0")
    implementation("org.jetbrains.kotlinx:kotlinx-serialization-json:1.13.0")
    implementation("io.ktor:ktor-server-netty:3.6.3")
    implementation("io.ktor:ktor-server-websockets:3.6.3")
    implementation("io.ktor:ktor-server-partial-content:3.6.3")
    implementation("io.ktor:ktor-server-auto-head-response:3.6.3")
    implementation("ch.qos.logback:logback-classic:1.6.10")

    testImplementation(kotlin("test"))
}

// What this is built from, for the page to compare with its own build: read from git at every build. Without git there is no word, and still a bridge.
val commit = runCatching {
    providers.exec { commandLine("git", "log", "-1", "--format=%H-%ct"); isIgnoreExitValue = true }.standardOutput.asText.get().trim()
}.getOrDefault("")

application {
    mainClass.set("cx.aphex.bridge.MainKt")
    applicationName = "bridge"
    // beat-link hands its news out on Swing's thread; headless keeps Java out of the Dock and off the screen.
    applicationDefaultJvmArgs = listOf("-Djava.awt.headless=true", "-Dbridge.build=$commit")
}

tasks.test {
    useJUnitPlatform()
}
