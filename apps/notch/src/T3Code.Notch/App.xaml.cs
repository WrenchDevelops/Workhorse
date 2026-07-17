using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.UI.Xaml;
using T3Code.Notch.Services;
using T3Code.Notch.ViewModels;
using T3Code.Notch.Views;

namespace T3Code.Notch;

public partial class App : Application
{
    private readonly IHost _host;

    public App()
    {
        InitializeComponent();
        _host = Host.CreateDefaultBuilder().ConfigureServices(services =>
        {
            services.AddSingleton<T3CodeConnectionOptions>();
            services.AddSingleton<T3CodeNotchClient>();
            services.AddHostedService(provider => provider.GetRequiredService<T3CodeNotchClient>());
            services.AddSingleton<NotchViewModel>();
            services.AddSingleton<MainWindow>();
        }).Build();
    }

    protected override async void OnLaunched(LaunchActivatedEventArgs args)
    {
        var window = _host.Services.GetRequiredService<MainWindow>();
        await _host.StartAsync();
        window.Activate();
    }
}
