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
    implementation("ch.qos.logback:logback-classic:1.6.10")

    testImplementation(kotlin("test"))
}

application {
    mainClass.set("cx.aphex.bridge.MainKt")
    applicationName = "bridge"
}

tasks.test {
    useJUnitPlatform()
}
